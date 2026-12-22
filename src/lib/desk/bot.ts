import { DurableObject } from "cloudflare:workers";
import type { JournalEvent } from "../types";
import { loadCandleBook } from "../quotes/candles";
import { loadCalendar } from "../news/server";
import { loadQuotes } from "../quotes/server";
import type { CalendarResult } from "../news/calendar";
import { ACTIVE_PARAMETERS } from "../strategy/parameters";
import {
  advance,
  markNews,
  newsSymbols,
  wantedSeries,
  applyCommand,
  applyQuoteSnapshot,
  decideProposal,
  markFeedFailure,
  seedDeskData,
  JOURNAL_LIMIT,
} from "./reduce";
import type { Proposal, ProposalRecord } from "../engine/types";
import {
  classifyClaim,
  fingerprint,
  ledgerKey,
  pruneLedgerSafely,
  type LedgerEntry,
  type LedgerStore,
} from "./ledger";
import { deskBoundary } from "./boundary";
import { mutateDesk, type DeskStore, type Gate } from "./critical";
import { resolveDeskOwner, SESSION_OWNER_HEADER } from "./identity";
import { fingerprintConfig } from "../strategy/assignment";
import { applyFingerprintBlocks, describeCheck, verifyStoredAssignments } from "../strategy/verify";
import type { BackupStore, MigrationFailure } from "./backup";
import { countTick, ensureSchema, rollbackTo, systemNow } from "./schema";
import { rollupBotState } from "./loops";
import type { CommandContext, DeskCommand, DeskData, DeskSnapshot } from "./types";

/**
 * The desk, running on a server.
 *
 * One of these per operator. It holds the accounts, strategies, rules,
 * positions and bot state that used to live in a browser's `localStorage`,
 * and it moves them forward on an alarm rather than on a `setInterval` in an
 * open tab.
 *
 * That is the whole of phase A. The trading behaviour is unchanged — the same
 * engine, the same signal generator, the same risk resolution, all of it moved
 * rather than rewritten — but a bot that stops when you close the tab was a
 * limitation of the old design, not a feature of it, and everything after this
 * (a broker connection, a WebSocket the Worker cannot hold on its own) needs
 * somewhere persistent to live.
 *
 * It still executes nothing. Every price is read-only, every fill is modelled,
 * and there is no order path to a broker from here or anywhere downstream.
 */

/** How often the desk steps forward. Matches the old in-tab interval. */
export const TICK_MS = 2500;

export class DeskBot extends DurableObject<Env> {
  /** Set once the stored state has been read into memory. */
  private cached: DeskData | null = null;

  /**
   * Which operator this desk belongs to.
   *
   * Stored rather than taken from each request, because an alarm arrives with
   * no request behind it and still has to write journal rows under the right
   * owner.
   */
  private deskId: string | null = null;

  private async load(): Promise<DeskData> {
    if (this.cached) return this.cached;
    this.cached = (await this.ctx.storage.get<DeskData>("state")) ?? seedDeskData();
    return this.cached;
  }

  private async save(data: DeskData): Promise<void> {
    this.cached = data;
    await this.ctx.storage.put("state", data);
  }

  /** This object's state, as `mutateDesk` reads and writes it. */
  private get store(): DeskStore {
    return { load: () => this.load(), save: (data) => this.save(data) };
  }

  /**
   * The region no other event is delivered inside.
   *
   * Bound here rather than passed around, and deliberately never entered
   * from inside another one: every caller of `mutateDesk` below is reached
   * from `fetch` or `alarm` with no gate already held, so there is no nesting
   * to deadlock on.
   */
  private get gate(): Gate {
    return (fn) => this.ctx.blockConcurrencyWhile(fn);
  }

  /**
   * Drop ledger entries past their retention window.
   *
   * Lazy and rate-limited: there is no timer for this, and sweeping on every
   * proposal would list the whole prefix for no benefit. The retention
   * guarantee is documented in `ledger.ts` and is bounded on purpose — 24
   * hours against a proposal lifetime capped at ten minutes.
   *
   * The sweep itself lives in `ledger.ts`, with the gate passed in rather
   * than reached for, so the concurrency correction is inside the function
   * under test instead of resting on this class remembering to wrap it. The
   * race it fixes, and why the gate is the fix, are documented there.
   *
   * The cost is honest and bounded: the desk is held shut for one prefix list
   * over at most 24 hours of proposals, at most once an hour.
   */
  private async pruneLedger(): Promise<void> {
    const result = await pruneLedgerSafely(
      (fn) => this.ctx.blockConcurrencyWhile(fn),
      this.ctx.storage as unknown as LedgerStore,
      Date.now,
    );
    if (result.failed !== undefined) console.warn("[desk] ledger sweep skipped", result.failed);
  }

  /* --------------------------------------- schema, migration, verification */

  /**
   * Set once this instance has confirmed the stored schema is current and
   * has verified every stored assignment fingerprint. (Phase A4.)
   *
   * Per instance, not per tick. The two pieces of work behind it — a version
   * read and a hash per assignment — are cold-start costs, and A4 §6
   * forbids rehashing every assignment on every tick. A hibernated object
   * waking up does them again, which is correct: it has just re-read the
   * blob from disk and has no more reason to trust it than it did the first
   * time.
   */
  private ready = false;

  /** The recorded refusal, when this desk's migration would not go through. */
  private migrationFailure: MigrationFailure | null = null;

  /**
   * Whether a backup may be on disk, so a quiet tick costs no `list`.
   *
   * Starts true, meaning "not yet looked". An object evicted part-way
   * through retention wakes on a desk that is already current, and starting
   * from false would leave its backup uncounted and undeleted for good. The
   * first tick looks, once, and turns this off if there is nothing there.
   */
  private backupsPresent = true;

  /**
   * How many times the desk's blob has been replaced under this instance, by
   * a migration or a rollback. (A4.1.)
   *
   * A tick notes this while it holds the gate and presents it when it comes
   * to be counted. If it has moved, that tick ran on a desk that no longer
   * exists. In memory is enough: work in flight does not survive the
   * instance, so there is never an old value to compare across a restart.
   */
  private lineage = 0;

  /** Called inside the gate by `schema.ts` at the moment a blob is replaced. */
  private replaced(data: DeskData): void {
    this.cached = data;
    this.lineage += 1;
    this.backupsPresent = true;
  }

  /** The storage interface `backup.ts` is written against. */
  private get backupStore(): BackupStore {
    return this.ctx.storage as unknown as BackupStore;
  }

  /**
   * Bring this instance's stored state up to the current schema, once.
   *
   * Called at the top of `fetch` and `alarm` — the two entry points — and
   * deliberately **not** from `load()`. `load()` is called from inside
   * `mutateDesk` and from inside the proposal path's own
   * `blockConcurrencyWhile`, and the migration has to take that gate itself;
   * entering it from within another one is the nesting this class has always
   * avoided (see the note on `gate` above).
   */
  private async ensureReady(): Promise<void> {
    if (this.ready) return;
    await this.migrateIfNeeded();
    await this.verifyOnLoad();
    this.ready = true;
  }

  /**
   * Bring the stored schema up to date, through the shared sequence.
   *
   * The sequence itself — backup, verify, migrate, validate, commit, and
   * what happens when any of those refuses — lives in `schema.ts`, where it
   * can be driven by an in-memory store and tested. This method is the
   * production wiring: the real storage, the real gate, the real clock, and
   * the in-memory flags that keep an already-current desk from paying for
   * the check again.
   */
  private async migrateIfNeeded(): Promise<void> {
    const outcome = await ensureSchema(this.gate, this.backupStore, systemNow, (data) =>
      this.replaced(data),
    );

    switch (outcome.kind) {
      case "current":
        return;
      case "migrated":
        console.warn(
          `[desk] migrated schema ${outcome.from} to ${outcome.to}, backup ${outcome.backup}`,
        );
        return;
      case "refused":
      case "already-refused":
        this.migrationFailure = outcome.failure;
        // A refusal always leaves its backup behind, so there is one to
        // sweep for — and a desk in this state keeps running on the old
        // schema, which has no `accountLoops` and therefore takes no new
        // entries at all. Existing positions are still managed every tick.
        this.backupsPresent = true;
        if (outcome.kind === "refused") {
          console.warn("[desk] schema migration refused", outcome.failure.reason);
        }
        return;
    }
  }

  /**
   * Re-check every stored assignment fingerprint, once per instance.
   *
   * Closes the gap the A3 report recorded as deferred: a fingerprint already
   * in storage was believed until the next write to that assignment. The
   * hashing happens outside the gate because it is pure computation over
   * values already in hand, and the verdicts are applied inside one, through
   * the ordinary mutation path.
   *
   * A verdict carries the fingerprint it judged, so an assignment rewritten
   * while the hashes were being computed is left alone rather than being
   * blocked by a verdict about a configuration it no longer has. See
   * `src/lib/strategy/verify.ts`.
   */
  private async verifyOnLoad(): Promise<void> {
    const data = await this.load();
    const assignments = data.assignments ?? [];
    if (assignments.length === 0) return;

    const checks = await verifyStoredAssignments(assignments);
    if (checks.every((c) => c.verdict === "valid")) return;

    const stepped = await mutateDesk(this.gate, this.store, (loaded) => {
      const current = loaded.assignments ?? [];
      const next = applyFingerprintBlocks(current, checks, Date.now());
      const changed = next.some((a, i) => a !== current[i]);
      return { data: changed ? { ...loaded, assignments: next } : loaded, events: [] };
    });

    // One operator-facing line per failed assignment, so the reason is in
    // the journal rather than only in a compliance block nobody reads.
    const events: JournalEvent[] = [];
    for (const check of checks) {
      const detail = describeCheck(check);
      if (detail === null) continue;
      events.push({
        id: `fp-${check.assignmentId}-${Date.now().toString(36)}`,
        timestamp: new Date().toISOString(),
        accountId:
          stepped.data.assignments?.find((a) => a.id === check.assignmentId)?.accountId ?? null,
        symbol: null,
        type: "strategy.assignment-unverified",
        severity: "warning",
        message: detail,
        details: {
          assignmentId: check.assignmentId,
          verdict: check.verdict,
          simulated: true,
          realExecution: false,
        },
      });
    }
    await this.appendJournal(events);
  }

  /**
   * Count one successful tick toward backup retention, and sweep.
   *
   * Called from `tick()` after the tick has completed, and nowhere else:
   * A4 §8 counts successful completed ticks, not attempts and not the fact
   * that the new schema was written. Skipped entirely when no backup is on
   * disk, which is every desk that has already been migrated and swept, so
   * an ordinary tick costs no extra storage operation.
   *
   * `countTick` takes the gate itself, so this must be called with none
   * held. `lineage` is the value the tick saw when it stepped the desk.
   */
  private async countTickForRetention(lineage: number): Promise<void> {
    if (!this.backupsPresent) return;
    const isCurrent = () => this.lineage === lineage;
    const outcome = await countTick(this.gate, this.backupStore, isCurrent);
    // Re-checked, because the gate has been released: a migration since then
    // wrote a backup this answer knows nothing about.
    if (isCurrent() && (outcome === null || outcome.remaining.length === 0)) {
      this.backupsPresent = false;
    }
  }

  /**
   * Put a verified backup back, on an authenticated operator's say-so.
   *
   * The checks, the verification and the restore live in `schema.ts`. What
   * belongs here is what only this object knows: that its cached copy and
   * its "schema already confirmed" flag are both now stale, because the
   * desk has just been moved back to an earlier shape and this instance has
   * to do its schema work again from scratch. That is applied inside the
   * gate, so a tick already queued behind this rollback steps the restored
   * desk rather than saving the old cached one over it.
   */
  private async rollback(
    key: string,
    operatorId: string | null,
  ): Promise<{ ok: boolean; detail: string }> {
    const outcome = await rollbackTo(
      this.gate,
      this.backupStore,
      key,
      operatorId,
      systemNow,
      (data) => {
        this.replaced(data);
        this.ready = false;
        this.migrationFailure = null;
      },
    );
    if (!outcome.ok) return outcome;
    return { ok: true, detail: outcome.detail };
  }

  private async owner(): Promise<string | null> {
    if (this.deskId === null) {
      this.deskId = (await this.ctx.storage.get<string>("deskId")) ?? null;
    }
    return this.deskId;
  }

  /* ---------------------------------------------------------- journal */

  private async appendJournal(events: JournalEvent[]): Promise<void> {
    const deskId = await this.owner();
    if (events.length === 0 || deskId === null) return;
    const statement = this.env.DB.prepare(
      "INSERT INTO desk_journal (id, desk_id, timestamp, account_id, symbol, type, severity, message, details, compliance)" +
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    await this.env.DB.batch(
      events.map((e) =>
        statement.bind(
          e.id,
          deskId,
          e.timestamp,
          e.accountId,
          e.symbol,
          e.type,
          e.severity,
          e.message,
          JSON.stringify(e.details ?? {}),
          e.compliance ? JSON.stringify(e.compliance) : null,
        ),
      ),
    );
  }

  private async readJournal(): Promise<JournalEvent[]> {
    const deskId = await this.owner();
    if (deskId === null) return [];
    const { results } = await this.env.DB.prepare(
      "SELECT id, timestamp, account_id, symbol, type, severity, message, details, compliance" +
        " FROM desk_journal WHERE desk_id = ? ORDER BY timestamp DESC, rowid DESC LIMIT ?",
    )
      .bind(deskId, JOURNAL_LIMIT)
      .all<{
        id: string;
        timestamp: string;
        account_id: string | null;
        symbol: string | null;
        type: string;
        severity: string;
        message: string;
        details: string;
        compliance: string | null;
      }>();

    return results.map((row) => ({
      id: row.id,
      timestamp: row.timestamp,
      accountId: row.account_id,
      symbol: row.symbol,
      type: row.type,
      severity: row.severity,
      message: row.message,
      details: JSON.parse(row.details),
      compliance: row.compliance ? JSON.parse(row.compliance) : undefined,
    })) as JournalEvent[];
  }

  /* ------------------------------------------------------------- tick */

  /**
   * One step: read the feed, mark the book against it, then run the engine.
   *
   * The feed is read here rather than in the browser because the bot has to
   * price its own positions with no tab open. The same cache sits in front of
   * it as before, so a desk being watched by three tabs and stepped by its own
   * alarm is still one upstream request every few seconds.
   */
  private async tick(): Promise<DeskData> {
    // Outside the gate, and before it: reading the feed is an outbound fetch,
    // which opens the input gate wherever it is awaited. Doing it first means
    // the desk is held shut only for the decision it feeds, and a check-in
    // arriving while a quote is in flight is applied to the state this tick
    // then loads -- rather than being buried under a copy read before it.
    //
    // The economic calendar beside it, only for a desk that would read one.
    // Every failure comes back as a value and the wait is bounded, so a broken
    // provider costs entries and never the management of an open position.
    const [quotes, calendar] = await Promise.all([loadQuotes(), this.calendar()]);

    // Candle history, out here for the same reason. The desk is read once to
    // see which series its running accounts could use; the decision below
    // resolves everything again from the state it holds inside the gate.
    // Only beside live quotes: a desk on modelled prices has no history, and
    // is not lent a real one.
    const candles = quotes.ok
      ? await loadCandleBook(wantedSeries(await this.load(), ACTIVE_PARAMETERS, Date.now(), calendar))
      : {};

    // Who this desk belongs to, read from storage rather than a request:
    // an alarm has none. Written once from the authenticated session that
    // created the desk, so it is the server's own answer and not a claim.
    // Null here refuses eligibility-dependent entries, which is the correct
    // answer for a desk whose owner was never recorded.
    const owner = await this.owner();

    let lineage = this.lineage;
    const stepped = await mutateDesk(this.gate, this.store, (data) => {
      // Read here, inside the gate: which desk this tick actually stepped.
      lineage = this.lineage;
      const now = Date.now();
      const priced = quotes.ok
        ? applyQuoteSnapshot(data, quotes.snapshot, now)
        : markFeedFailure(data, quotes.kind, now);
      return advance(markNews(priced, calendar, now), now, Math.random, owner, {
        candles,
        parameters: ACTIVE_PARAMETERS,
        calendar,
      });
    });

    // State first, journal after: the same ordering, and the same reason, as
    // the proposal path below.
    await this.appendJournal(stepped.events);
    // Only now, with the tick actually completed, does it count toward
    // backup retention. (Phase A4 — see `countTickForRetention`.)
    await this.countTickForRetention(lineage);
    return stepped.data;
  }

  /**
   * The calendar, if any running account has news blackout on.
   *
   * Always called outside the gate: it may make an outbound request.
   */
  private async calendar(): Promise<CalendarResult | null> {
    return newsSymbols(await this.load()).length > 0 ? loadCalendar(Date.now()) : null;
  }

  /**
   * True while the desk has something to do with nobody watching.
   *
   * The alarm exists so the bot survives a closed tab, which also means it has
   * to stop on its own: a Durable Object waking every 2.5 seconds forever, for
   * a desk nobody has opened in a month, is a bill rather than a feature. A
   * paused desk with a flat book is woken again by the next poll or command.
   */
  private busy(data: DeskData): boolean {
    /**
     * Running by either reckoning, or holding a book. (Phase A4.)
     *
     * `botState` is a rollup now, and `advance` recomputes it each tick — so
     * on a migrated desk the first two terms agree. They can disagree in two
     * situations and the alarm must survive both: a desk whose accounts have
     * just been started by a command that has not ticked yet, and a desk
     * still on the old schema because its migration was refused, whose
     * stored `botState` is the only thing that says it was running. Keeping
     * both terms means A4 cannot stop an alarm that would have kept firing
     * before it.
     */
    return (
      data.botState === "Running" ||
      rollupBotState(data) === "Running" ||
      data.positions.length > 0
    );
  }

  private async schedule(data: DeskData): Promise<void> {
    if (!this.busy(data)) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null) await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
  }

  async alarm(): Promise<void> {
    // The schema is brought current before anything reads the state. An
    // alarm is one of the two ways into this object, and the only one that
    // arrives with no request behind it.
    await this.ensureReady();
    const data = await this.tick();
    if (this.busy(data)) {
      await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  /* ------------------------------------------------------------ fetch */

  private async snapshot(data: DeskData): Promise<DeskSnapshot> {
    return { ...data, journal: await this.readJournal() };
  }

  private json(body: unknown): Response {
    return new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  /**
   * The object's only entry point, and the only place an unexpected failure
   * is allowed to become a response.
   *
   * A Durable Object that throws does not hand its caller a 500 — the
   * exception travels back across the stub and is *thrown* in the Worker, so
   * a route checking `response.ok` never runs at all. Everything below the
   * boundary therefore runs inside it, including the parts that used to sit
   * outside the proposal handler's own `try`: parsing the URL, reading the
   * owner out of storage, and recording it on first contact. Each of those is
   * a real failure mode, and each used to escape.
   *
   * What comes back is deliberately empty: a status and a stable error name.
   * The message is logged for an operator and never returned, because a
   * proposal's contents and the desk's internals are not an engine's
   * business. Expected refusals — a bad request, an unbound desk, a risk
   * limit — are decided below and keep their own meaningful statuses; this
   * catch only sees the ones nobody planned for.
   */
  override async fetch(request: Request): Promise<Response> {
    // The raw url, deliberately unparsed: see DeskRequestContext. Nothing
    // here may throw, or it throws outside the boundary it is building.
    return deskBoundary({ method: request.method, url: request.url }, () =>
      this.handle(request),
    );
  }

  private async handle(request: Request): Promise<Response> {
    // Same reason as in `alarm`, and before the owner is read: every path
    // below this line loads the desk, and none of them should be the first
    // to see an unmigrated blob.
    await this.ensureReady();

    /**
     * Establish, or decline to establish, who this desk belongs to.
     *
     * The owner is recorded on first contact so an alarm — which arrives with
     * no request behind it — still knows whose journal it is writing. Master
     * 04D.1 narrowed *which* first contact counts: `/api/desk` is the one
     * route designated to assert an owner, and only its own. Three other
     * routes reach this same object — `/api/engine/poll` and
     * `/api/engine/proposal` on an engine token, and `/api/engine/status` on
     * the operator's own session, read-only — and before this any of them
     * could record an owner for a desk no operator had ever opened.
     *
     * The status route is the interesting one: it has a real session and
     * could assert an owner correctly, but it is a read and owner
     * establishment belongs to a single designated route rather than to every
     * route holding a session. It does not send the header, so it cannot.
     *
     * A request without that header is still served on an unowned desk. It
     * simply runs with no operator, so every eligibility-dependent decision
     * below fails closed — the correct answer for a desk that is not set up.
     */
    const deskId = new URL(request.url).searchParams.get("desk");
    const decision = resolveDeskOwner({
      storedOwner: await this.owner(),
      deskParam: deskId,
      sessionOwner: request.headers.get(SESSION_OWNER_HEADER),
    });

    if (decision.kind === "refuse") {
      const status = decision.reason === "desk-id-missing" ? 400 : 403;
      return new Response(decision.reason, { status });
    }
    if (decision.kind === "establish") {
      this.deskId = decision.owner;
      await this.ctx.storage.put("deskId", decision.owner);
    }

    /**
     * An engine proposal, delivered by the agent-authenticated route.
     *
     * A path of its own rather than another entry in the command list,
     * because the answer is the decision — accepted, refused and why — and the
     * agent needs it. The command path returns a snapshot, and a duplicate
     * deliberately leaves no trace in one, so "what happened to my proposal?"
     * could not be answered from a snapshot at all.
     *
     * Nothing about reaching this method authorises anything. The desk still
     * decides, and it refuses proposals for an unbound desk, a paused bot, a
     * symbol its strategy does not trade, or any risk limit that binds.
     */
    if (request.method === "POST" && new URL(request.url).pathname === "/proposal") {
      const body = (await request.json().catch(() => null)) as {
        proposal?: Proposal;
        receivedAt?: number;
      } | null;
      if (!body?.proposal) return new Response("proposal required", { status: 400 });

      const proposal = body.proposal;
      const receivedAt = body.receivedAt ?? Date.now();
      // Computed before the gate below, because hashing is not a storage
      // operation and doing it inside would hold the desk shut for no reason.
      const incoming = await fingerprint(proposal);
      const key = ledgerKey(proposal.proposalId);
      const owner = await this.owner();
      // The desk's own calendar, read out here so the claim below never waits
      // on another company's server.
      const calendar = await this.calendar();

      /**
       * Claim, decide and persist as one indivisible step.
       *
       * `blockConcurrencyWhile` is the whole point of this block. Durable
       * Object input gates close around storage operations, but the journal
       * write below is an outbound D1 call — not storage — so the previous
       * implementation left a window between "is this id new?" and "record
       * that it is not" that a second copy of the same request could walk
       * straight through. Two requests, one proposal id, two positions.
       *
       * Inside this callback no other event is delivered to this object, and
       * the single `put` writes the desk state and the ledger entry together,
       * so a position can never exist without the claim that authorised it.
       */
      const decided = await this.ctx.blockConcurrencyWhile(
        async (): Promise<
          | { kind: "fresh"; record: ProposalRecord; events: JournalEvent[]; data: DeskData }
          | { kind: "settled"; record: ProposalRecord }
        > => {
          const prior = await this.ctx.storage.get<LedgerEntry>(key);
          const verdict = classifyClaim(prior, incoming);

          if (verdict.kind === "replay") {
            // The original answer, verbatim. An agent whose first response was
            // lost needs to learn what actually happened, and "duplicate" on
            // its own does not tell it whether a position exists.
            return { kind: "settled", record: verdict.entry.record };
          }

          if (verdict.kind === "conflict") {
            // Same name, different trade. Nothing is decided and nothing is
            // written: the first decision stands, and this one is refused
            // loudly rather than being quietly counted as a retry.
            return {
              kind: "settled",
              record: {
                // The record describes what was SUBMITTED, which is the
                // proposal in hand — not the one already on file. An operator
                // reading this needs to see the thing that was refused.
                proposalId: proposal.proposalId,
                symbol: proposal.symbol,
                direction: proposal.direction,
                entryType: proposal.entryType,
                strategyId: proposal.strategyId,
                regime: proposal.regime,
                setupScore: proposal.setupScore,
                createdAt: proposal.createdAt,
                expiresAt: proposal.expiresAt,
                receivedAt,
                outcome: {
                  kind: "rejected",
                  reason: "idempotency-conflict",
                  detail:
                    "This proposal id was already used for a different proposal. Nothing was opened.",
                },
              },
            };
          }

          const data = await this.load();
          const { result, record } = decideProposal(data, {
            type: "ingestProposal",
            proposal,
            receivedAt,
            // The desk's own id, not the proposal's claim about it.
            deskId: owner,
          }, calendar);

          const entry: LedgerEntry = { fingerprint: incoming, record, decidedAt: Date.now() };
          // One write. The state and the claim cannot diverge, because there
          // is no moment at which one exists and the other does not.
          await this.ctx.storage.put({ state: result.data, [key]: entry });
          this.cached = result.data;

          return { kind: "fresh", record, events: result.events, data: result.data };
        },
      );

      if (decided.kind === "fresh") {
        // Outside the gate, and deliberately after the claim: the journal is
        // D1, a different store, so it cannot join the atomic write above. The
        // ordering chosen is the safe one — a journal row may in principle be
        // lost if D1 fails here, but a position can never be opened twice.
        await this.appendJournal(decided.events);
        // An accepted proposal opens a position, and a desk with a position
        // has something to manage even if the bot is later paused.
        await this.schedule(decided.data);
        await this.pruneLedger();
      }

      return this.json({ record: decided.record } satisfies { record: ProposalRecord });
    }

    if (request.method === "GET") {
      let data = await this.load();
      // A watched desk is kept current by whoever is watching it, so a poll
      // steps it when the alarm has not. Both paths run the same tick.
      if (Date.now() - data.lastHeartbeat >= TICK_MS) data = await this.tick();
      await this.schedule(data);
      return this.json(await this.snapshot(data));
    }

    if (request.method === "POST") {
      const body = (await request.json().catch(() => null)) as {
        commands?: DeskCommand[];
        operatorId?: string;
      } | null;
      const commands = body?.commands ?? [];

      // Who is asking, as the server knows it.
      //
      // A Durable Object is not addressable from outside the Worker, so this
      // body was written by one of our own routes. Only `/api/desk` sets
      // `operatorId`, and it sets it from `session.user.id` — never from the
      // request it received. The engine's authenticated poll reaches this
      // same handler to record a check-in and sets nothing, which leaves it
      // null and unable to record evidence. That is deliberate: an engine
      // may say it saw the desk, never that an operator verified anything.
      //
      // The desk id is NOT used here. It equals the operator's user id, but
      // the engine path supplies one too, so reading identity from it would
      // let a poll wear the operator's name.
      const ctx: CommandContext = {
        operatorId: typeof body?.operatorId === "string" && body.operatorId !== ""
          ? body.operatorId
          : null,
        now: Date.now(),
      };

      /**
       * Rollback, handled here rather than in the reducer. (Phase A4.)
       *
       * Taken out of the command batch before anything else runs, because
       * restoring a backup replaces the entire stored blob — the reducer is
       * handed the current state and returns the next one, and the next one
       * here is a blob it has never seen. It is also the one command whose
       * authorisation has to be checked at this level: `ctx.operatorId` is
       * non-null only on `/api/desk`, which sets it from `session.user.id`.
       * The engine's authenticated poll reaches this same handler and sets
       * nothing, so an engine token cannot roll a desk back.
       *
       * Answered with its own response rather than a snapshot, so an
       * operator learns whether the backup verified. Mixing it into a batch
       * with other commands is refused: the rest of the batch would be
       * applied to a state that no longer exists.
       */
      const rollbacks = commands.filter((c) => c.type === "rollbackSchema");
      if (rollbacks.length > 0) {
        if (commands.length !== rollbacks.length || rollbacks.length !== 1) {
          return new Response("rollbackSchema must be sent on its own", { status: 400 });
        }
        const only = rollbacks[0] as Extract<DeskCommand, { type: "rollbackSchema" }>;
        const outcome = await this.rollback(only.backupKey, ctx.operatorId);
        if (!outcome.ok) return new Response(outcome.detail, { status: 403 });

        await this.appendJournal([
          {
            id: `rb-${Date.now().toString(36)}`,
            timestamp: new Date().toISOString(),
            accountId: null,
            symbol: null,
            type: "config.changed",
            severity: "warning",
            message: `Desk state rolled back by the operator: ${outcome.detail}.`,
            details: {
              backupKey: only.backupKey,
              operator: ctx.operatorId ?? "",
              simulated: true,
              realExecution: false,
            },
          },
        ]);

        const data = await this.load();
        await this.schedule(data);
        return this.json(await this.snapshot(data));
      }

      /**
       * Fingerprint every assignment write before the reducer runs.
       *
       * Hashing is asynchronous and `applyCommand` is not, so this is the
       * last point where an `await` is possible. Keyed by position rather
       * than by assignment id, so two writes to the same id in one batch each
       * get their own answer instead of sharing the later one.
       *
       * Anything the caller sent in `configFingerprint` is ignored. The
       * server hashes the config it is about to store, which is the only
       * fingerprint worth having.
       */
      const fingerprints = new Map<number, string>();
      for (const [i, command] of commands.entries()) {
        if (command.type !== "upsertAssignment") continue;
        const fp = await fingerprintConfig(command.assignment.config);
        if (fp !== null) fingerprints.set(i, fp);
      }

      // Including `recordEngineSeen`, the authenticated poll's check-in. It
      // is read, applied and persisted without the desk being touched in
      // between, so a concurrent tick or proposal can neither lose it nor be
      // lost by it. The journal write that used to sit between the read and
      // the write is now after both.
      const stepped = await mutateDesk(this.gate, this.store, (loaded) => {
        let data = loaded;
        const events: JournalEvent[] = [];
        for (const [i, command] of commands.entries()) {
          const result = applyCommand(
            data,
            command,
            command.type === "upsertAssignment"
              ? { ...ctx, assignmentFingerprint: fingerprints.get(i) ?? null }
              : ctx,
          );
          data = result.data;
          events.push(...result.events);
        }
        return { data, events };
      });
      const data = stepped.data;

      await this.appendJournal(stepped.events);
      // Starting the bot has to start the alarm, or pressing Run would only
      // work while a tab stayed open — which is the bug this phase exists to
      // fix.
      await this.schedule(data);

      return this.json(await this.snapshot(data));
    }

    return new Response("method not allowed", { status: 405 });
  }
}
