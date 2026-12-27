/**
 * Test only: runs the desk's own Durable Object class inside workerd.
 *
 * `Desk` adds doors for setting up, reading and crashing the object. It changes nothing the desk does:
 * every proposal, command and alarm goes straight to `DeskBot`. `WatchedDesk` also notes each storage
 * write, and can fail one. `SlowDesk` makes storage slow, so that decisions really overlap.
 * `SlowUnlockedDesk` is broken on purpose, to show that these tests can see a race.
 */
import { DeskBot } from "../../src/lib/desk/bot";
import { accountFixture, PROVIDER, strategyFixture } from "../../src/lib/desk/a4-fixtures";
import { ledgerKey } from "../../src/lib/desk/ledger";
import { setAllLoops, syncLoops } from "../../src/lib/desk/loops";
import { seedDeskData } from "../../src/lib/desk/reduce";
import type { DeskData } from "../../src/lib/desk/types";
import { INITIAL_ENGINE_STATE } from "../../src/lib/engine/types";
import { TEST_OPERATOR } from "../../src/lib/sim/admission-fixtures";
import { OPEN_CONFIG, series } from "../../src/lib/strategy/candle-fixtures";
import type { SimulatedPosition } from "../../src/lib/types";
import type { DeskView, HeldPosition, Setup, Write } from "./shapes";

/** Every other limit is out of the way, so only the desk-wide six can refuse. */
const LIMITS = {
  sizingMode: "fixed-lot" as const, baseLotSize: 0.01, partials: [], stopLossPips: 500,
  breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 }, trailing: { enabled: false, startPips: 0, distancePips: 0 },
  maxAccountExposurePct: 0, maxConcurrentExposurePct: 0, maxHoldingMinutes: 0, dailyLossLimit: 0, maxDrawdownPct: 0,
  maxConsecutiveLosses: 0, maxSpreadPoints: 0, maxSlippagePoints: 0, minHoldingSeconds: 0, maxTradesPerHour: 0, maxOrdersPerMinute: 0,
  positionsPerSetup: 1, maxOpenSetups: 99, maxOpenPositions: 99,
};

function held(h: HeldPosition, i: number, now: number): SimulatedPosition {
  return {
    id: `held-${i}`, ticket: `held-${i}`, accountId: h.account, symbol: "XAUUSD", direction: "long",
    lots: h.lots ?? 0.01, initialLots: h.lots ?? 0.01, entryPrice: h.pending ? 3755 : 3750, currentPrice: 3750, markedAt: now,
    stopLoss: h.stop ?? 3700, initialStop: h.stop ?? 3700, stopSource: "initial", takeProfits: h.targets ?? [],
    // Each its own setup, a minute apart.
    openedAt: new Date(now - (i + 1) * 60_000).toISOString(),
    status: h.pending ? "Pending" : "Open", orderType: h.pending ? "Buy Stop" : "Market",
    strategyId: "str-1", rules: { kind: "momentum-pullback" }, pipValue: 10, pipSize: 0.1,
    priceBasis: "quote", markedToMarket: true,
  } as unknown as SimulatedPosition;
}

function desk(s: Setup): DeskData {
  const now = Date.now(), seed = seedDeskData();
  const ids = Array.from({ length: s.accounts }, (_, i) => `acc-${i + 1}`);
  return setAllLoops(syncLoops({
    ...seed, providers: [PROVIDER], accounts: ids.map((id) => accountFixture(id)),
    strategies: [strategyFixture({ ...OPEN_CONFIG, sessions: [], customWindow: { enabled: true, start: "00:00", end: "23:59" }, accountIds: ids })],
    accountLoops: {}, defaults: { ...seed.defaults, ...LIMITS, ...s.limits }, overrides: {},
    positions: (s.positions ?? []).map((p, i) => held(p, i, now)),
    engine: { ...INITIAL_ENGINE_STATE, bound: s.bound ?? true, lastSeenAt: now }, lastHeartbeat: now,
    feed: {
      status: "live", failure: null, problems: {}, source: "test", fetchedAt: now, unsupported: [],
      quotes: { XAUUSD: { symbol: "XAUUSD", instrument: "XAU_USD", bid: 3749.9, ask: 3750.1, mid: 3750, spread: 0.2, quotedAt: now, tradeable: true } },
    } as unknown as DeskData["feed"],
  }, now), "Running", now);
}

const gold = (d: DeskData | undefined, pending: boolean) =>
  (d?.positions ?? []).filter((p) => p.symbol === "XAUUSD" && (p.status === "Pending") === pending).length;

export class Desk extends DeskBot {
  protected writes: Write[] = [];
  /** What to do to the next write of the desk. */
  protected nextWrite: "fail" | "crash-before" | "crash-after" | null = null;

  override async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/__setup") {
      const setup = (await request.json()) as Setup;
      await this.ctx.storage.put({ state: desk(setup), deskId: TEST_OPERATOR });
      if (setup.alarmInMs !== undefined) await this.ctx.storage.setAlarm(Date.now() + setup.alarmInMs);
      return new Response("ok");
    }
    // Straight from storage, never from the object's memory.
    if (pathname === "/__read") {
      const d = await this.ctx.storage.get<DeskData>("state");
      const ledger = await this.ctx.storage.list({ prefix: ledgerKey("") });
      const view: DeskView = {
        open: gold(d, false), pending: gold(d, true), ledger: ledger.size, writes: this.writes,
        positions: (d?.positions ?? []).map(({ id, accountId, status, lots, openedAt }) => ({ id, accountId, status, lots, openedAt })),
        closed: (d?.closedTrades ?? []).map(({ accountId, exitReason, lots }) => ({ accountId, exitReason, lots })),
        decisions: Object.values(d?.accountLoops ?? {}).flatMap((l) => Object.values(l.decisions ?? {}).map((x) => x.reason)),
        money: (d?.accounts ?? []).map(({ balance, equity, equityHistory: h }) => ({ balance, equity, peak: h?.peak, worst: h?.maxDrawdown })),
      };
      return Response.json(view);
    }
    if (pathname === "/__quiet") { await this.ctx.storage.deleteAlarm(); return new Response("ok"); }
    if (pathname === "/__next-write") { this.nextWrite = (await request.json()) as "fail"; return new Response("ok"); }
    // Throws the live object away, as a crash or an eviction would.
    if (pathname === "/__crash") { this.ctx.abort("test crash"); return new Response("unreachable"); }
    return super.fetch(request);
  }
}

export class WatchedDesk extends Desk {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    let locked = 0;
    const lock = ctx.blockConcurrencyWhile.bind(ctx);
    ctx.blockConcurrencyWhile = (fn) => lock(async () => { locked += 1; try { return await fn(); } finally { locked -= 1; } });
    const put = ctx.storage.put.bind(ctx.storage) as (...a: unknown[]) => Promise<void>;
    ctx.storage.put = (async (...a: unknown[]) => {
      const entries = (typeof a[0] === "string" ? { [a[0]]: a[1] } : a[0]) as Record<string, unknown>;
      const next = entries.state ? this.nextWrite : null;
      if (next === "fail") { this.nextWrite = null; throw new Error("test: storage refused the write"); }
      if (next === "crash-before") ctx.abort("test crash before the write");
      if (next === "crash-after") { await put(...a); ctx.abort("test crash after the write"); }
      if (entries.state) this.writes.push({
        keys: Object.keys(entries).map((k) => (k === "state" ? k : "ledger")), locked: locked > 0,
        open: gold(entries.state as DeskData, false), pending: gold(entries.state as DeskData, true),
      });
      return put(...a);
    }) as never;
  }
}

const pause = () => new Promise<void>((done) => setTimeout(done, 5));

/** The shipped lock over slow storage. A timer lets other requests in wherever no lock is held. */
export class SlowDesk extends Desk {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const { storage } = ctx;
    const get = storage.get.bind(storage) as (...a: unknown[]) => Promise<unknown>;
    const put = storage.put.bind(storage) as (...a: unknown[]) => Promise<void>;
    storage.get = (async (...a: unknown[]) => { await pause(); return get(...a); }) as never;
    storage.put = (async (...a: unknown[]) => { await pause(); return put(...a); }) as never;
  }
}

/** Broken on purpose: the same storage, with the lock taken away. */
export class SlowUnlockedDesk extends SlowDesk {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile = (fn) => fn();
  }
}

/** The lock taken away, over storage at its normal speed. */
export class UnlockedDesk extends Desk {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile = (fn) => fn();
  }
}

type Names = "DESK" | "WATCHED" | "SLOW" | "SLOW_UNLOCKED" | "UNLOCKED";

/** `/<class>/<desk>/<path>` reaches one desk. `/fan/...` sends many proposals from inside one Worker request. */
export default {
  async fetch(request: Request, env: Record<Names, DurableObjectNamespace>): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/candles") {
      const s = series("pullback", { now: Date.now(), mode: "live" });
      return Response.json({ candles: s.candles.map((c) => ({ time: String(c.time / 1000), complete: true, volume: 100, mid: { o: String(c.open), h: String(c.high), l: String(c.low), c: String(c.close) } })) });
    }
    const [, first, ...rest] = url.pathname.split("/");
    const fan = first === "fan";
    const [name, desk, ...path] = fan ? rest : [first, ...rest];
    const ns = env[name as Names];
    const call = (p: string, init: { method: string; body: string | null }) =>
      ns.get(ns.idFromName(desk)).fetch(`https://desk.internal/${p}?desk=${TEST_OPERATOR}`, init)
        .catch((e: unknown) => new Response(String(e), { status: 599 }));
    if (fan) {
      const bodies = (await request.json()) as unknown[];
      const answers = await Promise.all(bodies.map(async (b) => (await call("proposal", { method: "POST", body: JSON.stringify(b) })).json()));
      return Response.json(answers);
    }
    return call(path.join("/"), { method: request.method, body: request.method === "GET" ? null : await request.text() });
  },
};
