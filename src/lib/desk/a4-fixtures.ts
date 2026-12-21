/**
 * Phase A4 test fixtures: v1 desk blobs, and an in-memory storage.
 * **Not production code.**
 *
 * Imported only by `*.test.ts`, never by the app, following the precedent of
 * `src/lib/sim/admission-fixtures.ts`.
 *
 * Two things live here. The v1 blobs are what A4 §11 calls *"representative
 * v1 fixtures"* — desks in the shape every stored desk was in before this
 * phase, built by stripping the A4 fields rather than by hand, so they
 * cannot drift away from what the production seed actually produces.
 *
 * The in-memory store is the other half. A4 §11 asks for the strongest
 * practical boundary tests where a real Workers test pool is unavailable,
 * and this is what lets `schema.ts` be driven through its real sequence —
 * the real ordering, the real re-entry behaviour, the real retention
 * arithmetic — against a store whose semantics follow the documented
 * Durable Object Storage API.
 *
 * What it does **not** reproduce, and no test using it may claim: workerd's
 * own `blockConcurrencyWhile`, and the atomicity of a real multi-key `put`.
 */

import type { BrokerAccount, ProviderPolicy, StrategyProfile } from "../types";
import type { StrategyAssignment, StrategyAssignmentConfig } from "../strategy/assignment";
import { cloneConfig } from "../strategy/assignment";
import { eligibleAccount, permissiveProvider } from "../sim/admission-fixtures";
import { seedDeskData } from "./reduce";
import type { BackupStore } from "./backup";
import type { DeskData } from "./types";

export const A4_NOW = Date.UTC(2026, 11, 21, 18, 0, 0);
export const A4_AT = new Date(A4_NOW).toISOString();

export const PROVIDER: ProviderPolicy = permissiveProvider("prov-a");
export const PROVIDER_B: ProviderPolicy = permissiveProvider("prov-b");

export const CONFIG: StrategyAssignmentConfig = {
  kind: "momentum-pullback",
  symbols: ["XAUUSD"],
  direction: "both",
  timeframe: "5m",
  sessions: ["London"],
  customWindow: { enabled: false, start: "08:00", end: "17:00" },
  trendFilter: false,
  volatilityFilter: false,
  spreadLimitPoints: 40,
  cooldownSeconds: 0,
  newsBlackout: false,
  entrySensitivity: 10,
};

/** A complete strategy. Every configurable field stated, never inherited. */
export function strategyFixture(over: Partial<StrategyProfile> = {}): StrategyProfile {
  return {
    id: "str-1",
    name: "Fixture Strategy",
    preset: "custom",
    accountIds: [],
    updatedAt: A4_AT,
    ...cloneConfig(CONFIG),
    ...over,
  } as StrategyProfile;
}

/** An account that genuinely passes the A2 eligibility gate. */
export function accountFixture(
  id: string,
  over: Partial<BrokerAccount> = {},
  policy: ProviderPolicy = PROVIDER,
): BrokerAccount {
  const base: BrokerAccount = {
    id,
    kind: "prop-firm",
    providerId: policy.id,
    broker: "Fixture",
    platform: "MT5",
    label: `Account ${id}`,
    mode: "Paper",
    status: "Connected",
    server: "fixture-server",
    accountId: id,
    currency: "USD",
    balance: 10_000,
    equity: 10_000,
    freeMargin: 10_000,
    leverage: 100,
    symbolMap: [],
    enabled: true,
    lastUpdate: A4_AT,
    automationEnabled: true,
  };
  return { ...eligibleAccount({ ...base, ...over }, policy).account, ...over, id };
}

export function assignmentFixture(over: Partial<StrategyAssignment> = {}): StrategyAssignment {
  return {
    id: "asg-1",
    strategyId: "str-1",
    accountId: "acc-1",
    config: cloneConfig(CONFIG),
    configFingerprint: "a3.1:placeholder",
    enabled: true,
    compliance: { blocks: [], evaluatedAt: A4_AT },
    createdAt: A4_AT,
    updatedAt: A4_AT,
    ...over,
  };
}

/**
 * A desk in the v1 shape: no `schemaVersion`, no `accountLoops`.
 *
 * Built by deleting those two fields from a current desk rather than by
 * writing a v1 literal, so a field added to `DeskData` later cannot quietly
 * go missing from the fixtures and leave the migration tests passing against
 * a blob that no longer resembles anything real.
 */
export function v1Desk(over: Partial<DeskData> = {}): DeskData {
  const base: DeskData = { ...seedDeskData(), ...over };
  delete base.schemaVersion;
  delete base.accountLoops;
  delete base.loopCursor;
  return base;
}

/** A v1 desk with accounts, a strategy and whatever assignments are given. */
export function v1Populated(over: Partial<DeskData> = {}): DeskData {
  const a1 = accountFixture("acc-1");
  const a2 = accountFixture("acc-2");
  return v1Desk({
    providers: [PROVIDER, PROVIDER_B],
    accounts: [a1, a2],
    strategies: [strategyFixture({ accountIds: ["acc-1"] })],
    botState: "Paused",
    activeStrategyId: "str-1",
    selectedAccountId: "acc-1",
    lastHeartbeat: A4_NOW,
    dataEpoch: A4_NOW - 86_400_000,
    ...over,
  });
}

/**
 * Durable Object storage, in memory.
 *
 * Follows the documented contract for the methods `backup.ts` and
 * `schema.ts` use: `list` resolves to a `Map`, the object form of `put`
 * commits every pair, `delete` takes an array and answers how many keys it
 * removed. Values are structured-cloned on the way in and out, so a test
 * cannot accidentally mutate "stored" state through a reference it kept —
 * which real storage would not permit either.
 */
export interface FakeStore extends BackupStore {
  /** Everything stored, for assertions. */
  readonly keys: () => string[];
  /** Direct read, bypassing the clone, for setting a scenario up. */
  readonly seed: (key: string, value: unknown) => void;
  /** Counts of each operation, for proving a tick costs nothing extra. */
  readonly ops: { get: number; put: number; list: number; delete: number };
  /** Make the next `put` of this key throw, to model a failed write. */
  readonly failPut: (predicate: (keys: string[]) => boolean) => void;
}

export function fakeStore(initial: Record<string, unknown> = {}): FakeStore {
  const data = new Map<string, unknown>(Object.entries(initial));
  const ops = { get: 0, put: 0, list: 0, delete: 0 };
  let shouldFail: ((keys: string[]) => boolean) | null = null;

  const copy = <T>(v: T): T => (v === undefined ? v : (structuredClone(v) as T));

  return {
    ops,
    keys: () => [...data.keys()].sort(),
    seed: (key, value) => void data.set(key, value),
    failPut: (predicate) => void (shouldFail = predicate),

    async get<T>(key: string): Promise<T | undefined> {
      ops.get += 1;
      return copy(data.get(key)) as T | undefined;
    },

    async list({ prefix }: { prefix: string }): Promise<Map<string, unknown>> {
      ops.list += 1;
      const out = new Map<string, unknown>();
      for (const [k, v] of [...data.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        if (k.startsWith(prefix)) out.set(k, copy(v));
      }
      return out;
    },

    async put(entries: Record<string, unknown>): Promise<void> {
      ops.put += 1;
      const keys = Object.keys(entries);
      if (shouldFail?.(keys)) {
        shouldFail = null;
        throw new Error(`storage refused ${keys.join(", ")}`);
      }
      // All or nothing, which is what the documented API gives: "each method
      // is implicitly wrapped inside a transaction ... even when accessing
      // multiple key-value pairs".
      for (const [k, v] of Object.entries(entries)) data.set(k, copy(v));
    },

    async delete(keys: string[]): Promise<number> {
      ops.delete += 1;
      let n = 0;
      for (const k of keys) if (data.delete(k)) n += 1;
      return n;
    },
  };
}
