/**
 * The engine's two routes, end to end: request, verification, authorization,
 * desk, ledger, answer.
 *
 * The rules themselves are tested beside their own code. This shows that the
 * routes really apply them, in order, to a real `DeskBot`. The database is
 * SQLite in memory built from the repository's own migrations; Durable Object
 * storage is the in-memory stand-in. It is not a workerd integration test.
 */

import { readFileSync } from "node:fs";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// No strategy is approved in this build. `open` lets entries through so the
// controls behind that one can be reached; `real` is what ships.
const policy = vi.hoisted(() => ({ real: false }));
const cf = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));
vi.mock("../strategy/approvals", async (original) => {
  const real = await original<typeof import("../strategy/approvals")>();
  const open = await import("../strategy/approvals-fixture");
  return { get STRATEGY_APPROVALS() { return (policy.real ? real : open).STRATEGY_APPROVALS; } };
});
vi.mock("cloudflare:workers", () => ({
  env: cf.env,
  DurableObject: class {
    constructor(protected ctx: unknown, protected env: unknown) {}
  },
}));
vi.mock("../quotes/server", () => ({ loadQuotes: vi.fn() }));
vi.mock("../quotes/candles", () => ({ loadCandleBook: vi.fn() }));

import { POST as pollRoute } from "@/app/api/engine/poll/route";
import { POST as proposalRoute } from "@/app/api/engine/proposal/route";
import { accountFixture, assignmentFixture, CONFIG, fakeStore, PROVIDER, strategyFixture } from "../desk/a4-fixtures";
import { DeskBot } from "../desk/bot";
import { setAllLoops, syncLoops } from "../desk/loops";
import { seedDeskData } from "../desk/reduce";
import { STATE_KEY } from "../desk/schema";
import type { DeskData } from "../desk/types";
import { cloneConfig, fingerprintConfig } from "../strategy/assignment";
import { INITIAL_ENGINE_STATE } from "./types";

const { DatabaseSync: Sqlite } = process.getBuiltinModule("node:sqlite");
const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
const DESK = "operator-1";
const OTHER = "operator-2";
const TOKEN = "test-token-".padEnd(48, "x");

function d1() {
  const db: DatabaseSync = new Sqlite(":memory:");
  for (const file of ["0000_better_auth_init", "0001_desk_journal", "0002_engine_protocol", "0003_engine_authorization"]) {
    db.exec(readFileSync(new URL(`../../../drizzle/${file}.sql`, import.meta.url), "utf8"));
  }
  for (const id of [DESK, OTHER]) {
    db.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)").run(id, id, `${id}@example.test`);
  }
  for (const id of [DESK, "granted-but-missing"]) {
    db.prepare("INSERT INTO engine_desk_grant (engine_id, desk_id, created_at) VALUES ('default', ?, 0)").run(id);
  }
  const prepare = (sql: string) => {
    let args: SQLInputValue[] = [];
    const statement = {
      bind: (...values: SQLInputValue[]) => ((args = values), statement),
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    };
    return statement;
  };
  return {
    db,
    binding: { prepare, batch: async (list: Array<ReturnType<typeof prepare>>) => list.map((s) => s.run()) },
  };
}

async function boot(over: Partial<DeskData> = {}) {
  const { db, binding } = d1();
  const config = cloneConfig(CONFIG);
  const data = setAllLoops(
    syncLoops(
      {
        ...seedDeskData(),
        providers: [PROVIDER],
        accounts: [accountFixture("acc-1")],
        strategies: [strategyFixture({ accountIds: ["acc-1"] })],
        assignments: [assignmentFixture({ config, configFingerprint: (await fingerprintConfig(config))! })],
        accountLoops: {},
        lastHeartbeat: NOW,
        engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: NOW },
        feed: {
          status: "live", failure: null, source: "test", fetchedAt: NOW, unsupported: [],
          quotes: {
            XAUUSD: {
              symbol: "XAUUSD", instrument: "XAU_USD", bid: 3749.9, ask: 3750.1, mid: 3750, spread: 0.2, quotedAt: NOW, tradeable: true,
            },
          },
        },
        ...over,
      },
      NOW,
    ),
    "Running",
    NOW,
  );
  const store = fakeStore({ [STATE_KEY]: data, deskId: DESK });
  // One at a time, as the platform promises.
  let gate: Promise<unknown> = Promise.resolve();
  const ctx = {
    storage: {
      ...store,
      put: (key: string | Record<string, unknown>, value?: unknown) =>
        store.put(typeof key === "string" ? { [key]: value } : key),
      getAlarm: async () => null, setAlarm: async () => {}, deleteAlarm: async () => {},
    },
    blockConcurrencyWhile: <T>(fn: () => Promise<T>): Promise<T> => {
      const turn = gate.then(fn);
      gate = turn.catch(() => {});
      return turn;
    },
  };
  const bot = new DeskBot(ctx as never, { DB: binding } as never);
  /** Every desk the routes reached for. */
  const reached: string[] = [];
  const desk = { up: true };
  Object.assign(cf.env, {
    ENGINE_AGENT_TOKEN: TOKEN,
    DB: binding,
    DESK: {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        fetch: async (url: string, init: RequestInit) => {
          reached.push(name);
          if (!desk.up) throw new Error("no desk");
          return bot.fetch(new Request(url, init));
        },
      }),
    },
  });
  const state = async () => (await store.get<DeskData>(STATE_KEY))!;
  return { db, reached, desk, state };
}

let nonce = 0;
type Headers = Record<string, string | undefined>;
function call(route: typeof pollRoute, body: unknown, headers: Headers = {}) {
  nonce += 1;
  const all: Headers = {
    authorization: `Bearer ${TOKEN}`,
    "x-engine-timestamp": String(Date.now()),
    "x-engine-nonce": nonce.toString(16).padStart(32, "0"),
    "x-engine-request-id": `req-${nonce}`.padEnd(16, "0"),
    ...headers,
  };
  return route(
    new Request("https://desk.test/api/engine", {
      method: "POST",
      headers: Object.entries(all).filter((h): h is [string, string] => h[1] !== undefined),
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}
const PROPOSAL = {
  proposalId: "prop-000001", deskId: DESK, symbol: "XAUUSD", direction: "long", entryType: "market",
  entryPrice: null, stopLoss: 3700, takeProfits: [3800], strategyId: "engine-strat", regime: "trend",
  setupScore: 0.8, createdAt: NOW, expiresAt: NOW + 60_000,
};
const propose = (over: Record<string, unknown> = {}, headers?: Headers) =>
  call(proposalRoute, { proposal: { ...PROPOSAL, ...over } }, headers);
const answer = async (r: Response) => [r.status, (await r.json()) as Record<string, unknown>] as const;
const count = (db: DatabaseSync, table: string) =>
  (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  policy.real = false;
});
afterEach(() => void vi.useRealTimers());

const ROUTES = {
  poll: [pollRoute, { deskId: DESK, agentVersion: "t", state: "idle" }],
  proposal: [proposalRoute, { proposal: PROPOSAL }],
} as const;

describe.each(Object.entries(ROUTES))("credentials on the %s route", (_, [route, body]) => {
  it.each([
    ["no authorization", { authorization: undefined }, 401, "missing-authorization"],
    ["another scheme", { authorization: `Basic ${TOKEN}` }, 401, "malformed-authorization"],
    ["the wrong token", { authorization: `Bearer ${"y".repeat(48)}` }, 401, "invalid-token"],
    ["no nonce", { "x-engine-nonce": undefined }, 400, "missing-metadata"],
    ["an old timestamp", { "x-engine-timestamp": String(NOW - 3_600_000) }, 401, "timestamp-outside-window"],
  ] as Array<[string, Headers, number, string]>)("%s is refused before anything is read or written", async (_name, headers, status, error) => {
    const { db, reached } = await boot();
    const [code, json] = await answer(await call(route, body, headers));
    expect([code, json.error]).toEqual([status, error]);
    expect(JSON.stringify(json)).not.toContain(TOKEN);
    expect(reached).toEqual([]);
    expect(count(db, "engine_nonce") + count(db, "engine_heartbeat")).toBe(0);
  });

  it("with no token configured, nothing gets in", async () => {
    const { reached } = await boot();
    delete cf.env.ENGINE_AGENT_TOKEN;
    const [code, json] = await answer(await call(route, body));
    expect([code, json.error, reached]).toEqual([503, "no-token-configured", []]);
  });

  it("a captured request sent again is refused", async () => {
    const { reached } = await boot();
    const headers = { "x-engine-nonce": "c".repeat(32) };
    expect((await call(route, body, headers)).ok).toBe(true);
    const [code, json] = await answer(await call(route, body, headers));
    expect([code, json.error]).toEqual([409, "replayed-nonce"]);
    expect(reached).toHaveLength(1);
  });

  it("a desk it was not granted, and one that does not exist, get one answer and are not touched", async () => {
    const { db, reached } = await boot();
    const naming = (deskId: string) => ("proposal" in body ? { proposal: { ...PROPOSAL, deskId } } : { ...body, deskId });
    for (const deskId of [OTHER, "nobody", "granted-but-missing"]) {
      const [code, json] = await answer(await call(route, naming(deskId)));
      expect([code, json.error]).toEqual([403, "desk-not-authorized"]);
    }
    expect(reached).toEqual([]);
    expect(count(db, "engine_heartbeat")).toBe(0);
  });
});

describe("a malformed proposal", () => {
  it.each([
    ["text that is not JSON", "{not json", "not-an-object"],
    ["no proposal", {}, "not-an-object"],
    ["a list", { proposal: [PROPOSAL] }, "not-an-object"],
    ["no stop", { proposal: { ...PROPOSAL, stopLoss: undefined } }, "missing-field"],
    ["a stop written as text", { proposal: { ...PROPOSAL, stopLoss: "3700" } }, "wrong-type"],
    ["one already expired", { proposal: { ...PROPOSAL, createdAt: NOW - 60_000, expiresAt: NOW - 1 } }, "expired"],
  ])("%s is a 400, and the desk never hears of it", async (_name, body, error) => {
    const { reached } = await boot();
    const [code, json] = await answer(await call(proposalRoute, body));
    expect([code, json.error]).toEqual([400, error]);
    expect(reached).toEqual([]);
  });
});

describe("a valid proposal", () => {
  it("opens one simulated entry, journalled with the assignment that allowed it", async () => {
    const { db, state } = await boot();
    const [code, json] = await answer(await propose());
    expect([code, json.status]).toEqual([201, "accepted"]);
    const { positions, assignments } = await state();
    expect(positions.length).toBe(json.positions);
    expect(positions.every((p) => p.accountId === "acc-1" && p.stopLoss === 3700)).toBe(true);
    expect(JSON.stringify(json)).not.toContain(positions[0].id);
    const row = db.prepare("SELECT details FROM desk_journal WHERE type = 'order.filled'").get() as { details: string };
    expect(JSON.parse(row.details)).toMatchObject({
      strategyId: "str-1", assignmentId: "asg-1", configFingerprint: assignments![0].configFingerprint,
      simulated: true, realExecution: false,
    });
  });

  it("sent again, alone or twice at once, gets the first answer and opens nothing more", async () => {
    const { state } = await boot();
    const both = await Promise.all([propose(), propose()]);
    const opened = (await state()).positions;
    expect(opened.length).toBeGreaterThan(0);
    const again = await answer(await propose());
    for (const r of both) expect((await answer(r))[1].positions).toBe(again[1].positions);
    expect(again[1].status).toBe("accepted");
    expect((await state()).positions).toEqual(opened);
  });

  it("whose id was used for a different trade is refused", async () => {
    const { state } = await boot();
    await propose();
    const before = (await state()).positions;
    const [code, json] = await answer(await propose({ direction: "short", stopLoss: 3800, takeProfits: [3700] }));
    expect([code, json.reason]).toEqual([422, "idempotency-conflict"]);
    expect((await state()).positions).toEqual(before);
  });

  it.each([
    ["a stop on the wrong side", { stopLoss: 3760 }, "stop-on-wrong-side"],
    ["a symbol the strategy does not trade", { symbol: "EURUSD", stopLoss: 1, takeProfits: [] }, "symbol-not-in-strategy"],
  ])("is still the desk's to refuse: %s", async (_name, over, reason) => {
    const { state } = await boot();
    const [code, json] = await answer(await propose(over));
    expect([code, json.status, json.reason]).toEqual([422, "rejected", reason]);
    expect((await state()).positions).toHaveLength(0);
  });
});

describe("on the policy that ships", () => {
  it.each(["momentum-pullback", "mean-reversion", "breakout"] as const)("a %s desk opens nothing, whatever the engine claims", async (kind) => {
    policy.real = true;
    const config = { ...cloneConfig(CONFIG), kind };
    const { state } = await boot({
      strategies: [strategyFixture({ kind, accountIds: ["acc-1"] })],
      assignments: [assignmentFixture({ config, configFingerprint: (await fingerprintConfig(config))! })],
    });
    const [code, json] = await answer(await propose({ approved: true, retired: false, strategyId: "approved", kind: "new" }));
    expect([code, json.status, json.reason]).toEqual([422, "rejected", "strategy-retired"]);
    expect((await state()).positions).toHaveLength(0);
  });
});

describe("when the engine or the desk is away", () => {
  it("a proposal from an engine that stopped checking in is refused until it polls again", async () => {
    const { state } = await boot({ engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: NOW - 600_000 } });
    const [code, json] = await answer(await propose());
    expect([code, json.reason]).toEqual([422, "engine-not-connected"]);
    expect((await state()).positions).toHaveLength(0);

    const [, poll] = await answer(await call(pollRoute, { deskId: DESK }));
    expect(poll).toMatchObject({ work: "none", deskId: DESK, deskCheckIn: "recorded" });
    expect((await propose({ proposalId: "prop-000002" })).status).toBe(201);
  });

  it("a desk that cannot answer is reported as unknown, never as a refusal, and a retry is safe", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { desk, state } = await boot();
    desk.up = false;
    const [code, json] = await answer(await propose());
    expect([code, json.error, json.status]).toEqual([503, "desk-unavailable", undefined]);
    // The poll itself still succeeds, and says the check-in was not recorded.
    expect((await answer(await call(pollRoute, { deskId: DESK })))[1].deskCheckIn).toBe("unavailable");

    desk.up = true;
    const [retry, done] = await answer(await propose());
    expect(retry).toBe(201);
    expect((await state()).positions).toHaveLength(done.positions as number);
    vi.restoreAllMocks();
  });
});

describe("an assignment saved before news was removed", () => {
  it("takes no entries until it is saved again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const legacy = { ...cloneConfig(CONFIG), newsBlackout: true };
    const { state, reached } = await boot({
      assignments: [assignmentFixture({ config: legacy, configFingerprint: `a3.1:${"0".repeat(64)}` })],
    });
    expect((await propose()).status).toBe(422);
    const [old] = (await state()).assignments!;
    expect(old.compliance.blocks).toContain("fingerprint-version");

    // What the strategy page sends when any setting is changed.
    const stub = (cf.env.DESK as { get(n: string): { fetch(u: string, i: RequestInit): Promise<Response> } }).get(DESK);
    await stub.fetch(`https://desk.internal/?desk=${DESK}`, {
      method: "POST",
      body: JSON.stringify({ commands: [{ type: "upsertAssignment", assignment: { ...old, config: cloneConfig(old.config) } }] }),
    });
    const [saved] = (await state()).assignments!;
    expect(saved.config).not.toHaveProperty("newsBlackout");
    expect(saved.compliance.blocks).toEqual([]);
    expect((await propose({ proposalId: "prop-000002" })).status).toBe(201);
    expect(new Set(reached)).toEqual(new Set([DESK]));
    vi.restoreAllMocks();
  });
});
