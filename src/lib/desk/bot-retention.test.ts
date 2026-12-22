/**
 * Master 04F A4.1: the `DeskBot` class itself, racing a tick and a rollback.
 *
 * `retention.test.ts` proves the sequence; this proves the wiring — which
 * desk a tick says it stepped, when the cache changes, and that nothing
 * nests the gate. The class is the production one. The Workers base class,
 * the quote feed, D1 and storage are stand-ins, so this is **not** a Durable
 * Object integration test.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  env: {},
  DurableObject: class {
    constructor(
      protected ctx: unknown,
      protected env: unknown,
    ) {}
  },
}));
vi.mock("../quotes/server", () => ({
  loadQuotes: async () => ({ ok: false, kind: "not-configured" }),
}));

import { DeskBot } from "./bot";
import { serialGate } from "./critical";
import { SESSION_OWNER_HEADER } from "./identity";
import { listBackups, TICKS_KEY } from "./backup";
import { SCHEMA_VERSION, versionOf } from "./migrate";
import { STATE_KEY } from "./schema";
import { fakeStore, v1Populated, type FakeStore } from "./a4-fixtures";
import type { DeskData } from "./types";

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise<void>((r) => setTimeout(r, 0));
};

function boot(store: FakeStore) {
  const serial = serialGate();
  let inside = false;
  let nested = 0;
  let queued = 0;
  /** When set, the next `state` write waits on it, inside the gate. */
  let hold: { reached: () => void; until: Promise<void> } | null = null;

  const storage = {
    get: store.get,
    list: store.list,
    delete: store.delete,
    put: async (a: string | Record<string, unknown>, v?: unknown) => {
      if (a === STATE_KEY && hold) {
        const h = hold;
        hold = null;
        h.reached();
        await h.until;
      }
      return store.put(typeof a === "string" ? { [a]: v } : a);
    },
    getAlarm: async () => null,
    setAlarm: async () => {},
    deleteAlarm: async () => {},
  };
  const statement = { bind: () => statement, all: async () => ({ results: [] }) };
  const ctx = {
    storage,
    blockConcurrencyWhile: <T>(fn: () => Promise<T>): Promise<T> => {
      // Synchronously re-entered from a running callback: that is nesting.
      if (inside) nested += 1;
      queued += 1;
      return serial(async () => {
        const running = (() => {
          inside = true;
          try {
            return fn();
          } finally {
            inside = false;
          }
        })();
        return running;
      });
    },
  };
  const env = { DB: { prepare: () => statement, batch: async () => [] } };
  const bot = new DeskBot(ctx as never, env as never);

  return {
    bot,
    nested: () => nested,
    queued: () => queued,
    holdNextStateWrite() {
      let reached!: () => void;
      let release!: () => void;
      const at = new Promise<void>((r) => (reached = r));
      hold = { reached, until: new Promise<void>((r) => (release = r)) };
      return { at, release };
    },
    rollback: (backupKey: string) =>
      bot.fetch(
        new Request("https://desk/?desk=user-1", {
          method: "POST",
          headers: { [SESSION_OWNER_HEADER]: "user-1" },
          body: JSON.stringify({
            operatorId: "user-1",
            commands: [{ type: "rollbackSchema", backupKey }],
          }),
        }),
      ),
  };
}

const stored = async (store: FakeStore) => (await store.get<DeskData>(STATE_KEY))!;

describe("a rollback landing between a tick and its retention count", () => {
  it("keeps the backup and the reset counter", async () => {
    const store = fakeStore({ [STATE_KEY]: v1Populated() });
    const desk = boot(store);
    await desk.bot.alarm();
    await desk.bot.alarm();
    const [key] = await listBackups(store);
    expect(await store.get(TICKS_KEY)).toBe(2);

    // The third tick is stopped inside its gate, the rollback queues behind
    // it, and the tick's own count can only queue behind the rollback.
    const held = desk.holdNextStateWrite();
    const ticking = desk.bot.alarm();
    await held.at;
    const before = desk.queued();
    const rolling = desk.rollback(key);
    await settle();
    expect(desk.queued()).toBe(before + 1);
    held.release();

    expect((await rolling).status).toBe(200);
    await ticking;
    expect(await store.get(TICKS_KEY)).toBe(0);
    expect(await listBackups(store)).toEqual([key]);
    expect(versionOf(await stored(store))).toBe(1);
    expect(desk.nested()).toBe(0);
  });

  it("does not count a tick whose journal write outlasted the rollback", async () => {
    const store = fakeStore({ [STATE_KEY]: v1Populated() });
    const desk = boot(store);
    await desk.bot.alarm();
    await desk.bot.alarm();
    const [key] = await listBackups(store);

    // The journal is D1, outside every gate, and it sits between the tick
    // stepping the desk and the tick being counted. Hold it there while a
    // whole rollback starts and finishes.
    const inner = desk.bot as unknown as { appendJournal: (e: unknown[]) => Promise<void> };
    const real = inner.appendJournal.bind(desk.bot);
    let reached!: () => void;
    let release!: () => void;
    const at = new Promise<void>((r) => (reached = r));
    const until = new Promise<void>((r) => (release = r));
    inner.appendJournal = async (events) => {
      inner.appendJournal = real;
      reached();
      await until;
      return real(events);
    };

    const ticking = desk.bot.alarm();
    await at;
    expect((await desk.rollback(key)).status).toBe(200);
    release();
    await ticking;

    expect(await store.get(TICKS_KEY)).toBe(0);
    expect(await listBackups(store)).toEqual([key]);
  });

  it("a tick queued behind the rollback does not save the old desk over it", async () => {
    const store = fakeStore({ [STATE_KEY]: v1Populated() });
    const desk = boot(store);
    await desk.bot.alarm();
    const [key] = await listBackups(store);

    const held = desk.holdNextStateWrite();
    const first = desk.bot.alarm();
    await held.at;
    const rolling = desk.rollback(key);
    await settle();
    const second = desk.bot.alarm();
    await settle();
    held.release();

    expect((await rolling).status).toBe(200);
    await Promise.all([first, second]);
    expect(versionOf(await stored(store))).toBe(1);
    expect(await listBackups(store)).toEqual([key]);
  });
});

describe("retention across a restart", () => {
  it("resumes counting after the object is evicted, then stops looking", async () => {
    const store = fakeStore({ [STATE_KEY]: v1Populated() });
    await boot(store).bot.alarm();
    expect(await store.get(TICKS_KEY)).toBe(1);

    const woken = boot(store);
    await woken.bot.alarm();
    expect(await listBackups(store)).toHaveLength(1);
    await woken.bot.alarm();
    expect(await listBackups(store)).toEqual([]);
    expect(versionOf(await stored(store))).toBe(SCHEMA_VERSION);

    const lists = store.ops.list;
    await woken.bot.alarm();
    expect(store.ops.list).toBe(lists);
  });
});
