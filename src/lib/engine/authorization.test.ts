import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ENGINE_ID,
  DESK_NOT_AUTHORIZED,
  authorizedDesks,
  deskAuthorized,
  engineIdentityFor,
  wellFormedDeskId,
} from "./authorization";

/**
 * The check Master 03 did not have.
 *
 * Authentication answered *is this our engine?* and that answer was allowed to
 * stand in for *may this engine reach that desk?* — so a valid token plus an
 * edited `deskId` reached any desk on the account. Every case below is the
 * second question being asked separately, and every one of them is a request
 * that would have been authenticated perfectly well.
 */

/** A D1 stand-in holding a fixed set of grants. */
function grants(rows: Array<[engineId: string, deskId: string]>) {
  const set = new Set(rows.map(([e, d]) => `${e}\u0000${d}`));
  return {
    queries: [] as Array<{ sql: string; values: unknown[] }>,
    prepare(sql: string) {
      const self = this;
      return {
        bind(...values: unknown[]) {
          self.queries.push({ sql, values });
          return {
            async first<T>(): Promise<T | null> {
              const key = `${String(values[0])}\u0000${String(values[1])}`;
              return set.has(key) ? ({ granted: 1 } as T) : null;
            },
            async all<T>(): Promise<{ results: T[] }> {
              const engine = String(values[0]);
              const results = rows
                .filter(([e]) => e === engine)
                .map(([, d]) => ({ desk_id: d }) as T);
              return { results };
            },
          };
        },
      };
    },
  };
}

/** A database that is simply broken. */
const broken = {
  prepare() {
    return {
      bind() {
        return {
          first: async () => {
            throw new Error("D1 unavailable");
          },
          all: async () => {
            throw new Error("D1 unavailable");
          },
        };
      },
    };
  },
};

describe("engine identity", () => {
  it("resolves from the credential, not from anything a caller sends", () => {
    // One shared token, therefore one identity, and it is a constant rather
    // than something derived to look like per-engine identity.
    expect(engineIdentityFor("a".repeat(64))).toBe(DEFAULT_ENGINE_ID);
    expect(engineIdentityFor("b".repeat(64))).toBe(DEFAULT_ENGINE_ID);
  });
});

describe("desk id shape", () => {
  it("accepts an ordinary operator id", () => {
    expect(wellFormedDeskId("usr_01HZX")).toBe(true);
  });

  it.each([["", "empty"], ["x".repeat(65), "oversized"]])(
    "refuses an %s id",
    (value) => {
      expect(wellFormedDeskId(value)).toBe(false);
    },
  );

  it.each([[null], [undefined], [42], [{}], [["usr_1"]]])(
    "refuses a non-string id (%s)",
    (value) => {
      expect(wellFormedDeskId(value)).toBe(false);
    },
  );
});

describe("desk authorization", () => {
  const db = () =>
    grants([
      ["default", "desk-own"],
      ["default", "desk-second"],
      ["other-engine", "desk-theirs"],
    ]);

  it("allows an engine its own granted desk", async () => {
    expect(await deskAuthorized(db(), "default", "desk-own")).toBe(true);
  });

  it("allows every desk on an explicit multi-desk allowlist", async () => {
    const d = db();
    expect(await deskAuthorized(d, "default", "desk-own")).toBe(true);
    expect(await deskAuthorized(d, "default", "desk-second")).toBe(true);
  });

  it("refuses a desk granted to a different engine", async () => {
    // The desk exists and is perfectly real. It is simply not this engine's.
    expect(await deskAuthorized(db(), "default", "desk-theirs")).toBe(false);
  });

  it("refuses a desk that was never granted to anyone", async () => {
    expect(await deskAuthorized(db(), "default", "desk-nobodys")).toBe(false);
  });

  it("refuses an identity with no grants at all", async () => {
    // The table being empty for this engine is not permission. An
    // authorization check that defaults to yes when it finds nothing is not a
    // check, and this is the case that proves it fails closed.
    expect(await deskAuthorized(grants([]), "default", "desk-own")).toBe(false);
  });

  it("refuses a tampered desk id without asking the database", async () => {
    const d = db();
    expect(await deskAuthorized(d, "default", "")).toBe(false);
    expect(await deskAuthorized(d, "default", "x".repeat(65))).toBe(false);
    expect(await deskAuthorized(d, "default", { toString: () => "desk-own" })).toBe(false);
    expect(d.queries).toHaveLength(0);
  });

  it("refuses an absurd engine id without asking the database", async () => {
    const d = db();
    expect(await deskAuthorized(d, "", "desk-own")).toBe(false);
    expect(await deskAuthorized(d, "e".repeat(65), "desk-own")).toBe(false);
    expect(d.queries).toHaveLength(0);
  });

  it("fails closed when the lookup itself fails", async () => {
    // A database that cannot answer has not said yes. Logged without the ids,
    // because an operator's user id is not something to scatter through logs.
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await deskAuthorized(broken, "default", "desk-own")).toBe(false);
    expect(spy.mock.calls[0]?.join(" ")).not.toContain("desk-own");
    spy.mockRestore();
  });

  it("asks only for the exact pair, never for a list to filter", async () => {
    const d = db();
    await deskAuthorized(d, "default", "desk-own");
    expect(d.queries[0]!.sql).toContain("engine_id = ? AND desk_id = ?");
    expect(d.queries[0]!.values).toEqual(["default", "desk-own"]);
  });
});

describe("listing an engine's desks", () => {
  it("returns only that engine's grants", async () => {
    const d = grants([
      ["default", "desk-own"],
      ["other-engine", "desk-theirs"],
    ]);
    expect(await authorizedDesks(d, "default")).toEqual(["desk-own"]);
  });

  it("returns nothing when the lookup fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await authorizedDesks(broken, "default")).toEqual([]);
    spy.mockRestore();
  });
});

describe("the refusal itself", () => {
  it("says nothing about whether the desk exists", () => {
    // One answer for an unknown desk, another operator's desk, and a desk
    // that simply has no grant. Different answers would let an engine
    // enumerate the account's operators one id at a time.
    expect(DESK_NOT_AUTHORIZED.error).toBe("desk-not-authorized");
    expect(DESK_NOT_AUTHORIZED.detail).not.toMatch(/exist|unknown|found|no such/i);
  });
});
