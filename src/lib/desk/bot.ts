import { DurableObject } from "cloudflare:workers";
import type { JournalEvent } from "../types";
import { loadQuotes } from "../quotes/server";
import {
  advance,
  applyCommand,
  applyQuoteSnapshot,
  decideProposal,
  markFeedFailure,
  seedDeskData,
  JOURNAL_LIMIT,
} from "./reduce";
import type { Proposal, ProposalRecord } from "../engine/types";
import type { DeskCommand, DeskData, DeskSnapshot } from "./types";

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
    const now = Date.now();

    let data = await this.load();
    const quotes = await loadQuotes();
    data = quotes.ok
      ? applyQuoteSnapshot(data, quotes.snapshot, now)
      : markFeedFailure(data, quotes.kind, now);

    const stepped = advance(data, now);
    await this.appendJournal(stepped.events);
    await this.save(stepped.data);
    return stepped.data;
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
    return data.botState === "Running" || data.positions.length > 0;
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

  override async fetch(request: Request): Promise<Response> {
    // The caller has already checked the session; this is the operator it
    // belongs to. It is recorded on first contact so an alarm, which arrives
    // with no request behind it, still knows whose journal it is writing.
    const deskId = new URL(request.url).searchParams.get("desk");
    if (!deskId) return new Response("desk id required", { status: 400 });
    if ((await this.owner()) === null) {
      this.deskId = deskId;
      await this.ctx.storage.put("deskId", deskId);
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

      const data = await this.load();
      const { result, record } = decideProposal(data, {
        type: "ingestProposal",
        proposal: body.proposal,
        receivedAt: body.receivedAt ?? Date.now(),
        // The desk's own id, not the proposal's claim about it.
        deskId: await this.owner(),
      });

      await this.appendJournal(result.events);
      await this.save(result.data);
      // An accepted proposal opens a position, and a desk with a position has
      // something to manage even if the bot is later paused.
      await this.schedule(result.data);

      return this.json({ record } satisfies { record: ProposalRecord });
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
      } | null;
      const commands = body?.commands ?? [];

      let data = await this.load();
      const events: JournalEvent[] = [];
      for (const command of commands) {
        const result = applyCommand(data, command);
        data = result.data;
        events.push(...result.events);
      }

      await this.appendJournal(events);
      await this.save(data);
      // Starting the bot has to start the alarm, or pressing Run would only
      // work while a tab stayed open — which is the bug this phase exists to
      // fix.
      await this.schedule(data);

      return this.json(await this.snapshot(data));
    }

    return new Response("method not allowed", { status: 405 });
  }
}
