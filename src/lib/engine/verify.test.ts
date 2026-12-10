import { describe, expect, it } from "vitest";
import {
  CLOCK_SKEW_MS,
  NONCE_TTL_MS,
  type EngineVerification,
  type NonceStore,
} from "./types";
import {
  MIN_TOKEN_LENGTH,
  d1NonceStore,
  timingSafeEqual,
  verifyEngineRequest,
  type D1Like,
  type D1ResultLike,
  type D1StatementLike,
} from "./verify";

const TOKEN = "k".repeat(48);
const NONCE = "0123456789abcdef0123456789abcdef";
const REQUEST_ID = "req-01HQ8Z7Y4N";
const NOW = 1_765_000_000_000;

/** A newline, built rather than escaped, so no source encoding can eat it. */
const LF_INJECTION = `req-01${String.fromCharCode(10)}7Y4N`;

/** A store that accepts everything once. Enough for the non-replay cases. */
function openStore(): NonceStore & { seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    async claim(nonce) {
      if (seen.includes(nonce)) return false;
      seen.push(nonce);
      return true;
    },
  };
}

function build(overrides: Record<string, string | null> = {}): Request {
  const headers = new Headers();
  const defaults: Record<string, string> = {
    authorization: `Bearer ${TOKEN}`,
    "x-engine-timestamp": String(NOW),
    "x-engine-nonce": NONCE,
    "x-engine-request-id": REQUEST_ID,
  };
  for (const [name, value] of Object.entries({ ...defaults, ...overrides })) {
    if (value !== null) headers.set(name, value);
  }
  return new Request("https://et-scalp.example/api/engine/poll", { method: "POST", headers });
}

function verify(
  request: Request,
  extra: { token?: string | null; nonces?: NonceStore; now?: number } = {},
): Promise<EngineVerification> {
  return verifyEngineRequest(request, {
    token: extra.token === undefined ? TOKEN : extra.token,
    nonces: extra.nonces ?? openStore(),
    now: extra.now ?? NOW,
  });
}

/** Asserts a refusal and returns it, so the reason can be read without casts. */
function refused(result: EngineVerification) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected a refusal");
  return result;
}

describe("verifyEngineRequest", () => {
  it("accepts a well-formed request", async () => {
    const result = await verify(build());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.metadata).toEqual({ timestamp: NOW, nonce: NONCE, requestId: REQUEST_ID });
  });

  /* ------------------------------------------------------------ token */

  it("refuses when no token is configured, and blames itself", async () => {
    const result = refused(await verify(build(), { token: null }));
    expect(result.reason).toBe("no-token-configured");
    // 503 rather than 401: the agent did nothing wrong.
    expect(result.status).toBe(503);
  });

  it("refuses a configured token that is too short to be a secret", async () => {
    const short = "x".repeat(MIN_TOKEN_LENGTH - 1);
    const headers = build({ authorization: `Bearer ${short}` });
    const result = refused(await verify(headers, { token: short }));
    // Even though the request's token MATCHES the configured one.
    expect(result.reason).toBe("no-token-configured");
  });

  it("refuses a missing authorization header", async () => {
    expect(refused(await verify(build({ authorization: null }))).reason).toBe(
      "missing-authorization",
    );
  });

  it.each([
    ["no scheme", TOKEN],
    ["wrong scheme", `Basic ${TOKEN}`],
    ["scheme only", "Bearer"],
    ["scheme and nothing", "Bearer "],
    ["two values", `Bearer ${TOKEN} extra`],
  ])("refuses a malformed authorization header (%s)", async (_label, value) => {
    expect(refused(await verify(build({ authorization: value }))).reason).toBe(
      "malformed-authorization",
    );
  });

  it("accepts a lower-case scheme, which is not an attack", async () => {
    // RFC 7235 says the scheme is case-insensitive. A client that sends
    // "bearer" is following the spec, not probing us.
    expect((await verify(build({ authorization: `bearer ${TOKEN}` }))).ok).toBe(true);
  });

  it("refuses an incorrect token", async () => {
    const result = refused(await verify(build({ authorization: `Bearer ${"z".repeat(48)}` })));
    expect(result.reason).toBe("invalid-token");
    expect(result.status).toBe(401);
  });

  it("gives a token of the wrong length the same reason as a wrong one", async () => {
    // The reason code must not become a length oracle.
    const shortGuess = refused(await verify(build({ authorization: "Bearer zzzz" })));
    const longGuess = refused(await verify(build({ authorization: `Bearer ${"z".repeat(500)}` })));
    const wrongGuess = refused(await verify(build({ authorization: `Bearer ${"z".repeat(48)}` })));
    expect(shortGuess.reason).toBe("invalid-token");
    expect(longGuess.reason).toBe("invalid-token");
    expect(wrongGuess.reason).toBe("invalid-token");
  });

  it("refuses a token that differs only in the final character", async () => {
    const nearly = `${TOKEN.slice(0, -1)}Z`;
    expect(refused(await verify(build({ authorization: `Bearer ${nearly}` }))).reason).toBe(
      "invalid-token",
    );
  });

  it("checks the token before it touches the replay store", async () => {
    // The ordering that stops an unauthenticated caller filling our D1 with
    // rows at one request each.
    const store = openStore();
    await verify(build({ authorization: "Bearer wrong-token-entirely" }), { nonces: store });
    expect(store.seen).toEqual([]);
  });

  /* --------------------------------------------------------- metadata */

  it.each(["x-engine-timestamp", "x-engine-nonce", "x-engine-request-id"])(
    "refuses a request missing %s",
    async (header) => {
      expect(refused(await verify(build({ [header]: null }))).reason).toBe("missing-metadata");
    },
  );

  it.each([
    ["not a number", "not-a-number"],
    ["exponent form", "1.765e12"],
    ["hexadecimal", "0x19a0f2c1a00"],
    ["negative", "-1765000000000"],
    ["decimal point", "1765000000000.5"],
    ["empty", ""],
    ["Infinity", "Infinity"],
    ["NaN", "NaN"],
    ["absurdly long", "9".repeat(40)],
  ])("refuses a malformed timestamp (%s)", async (_label, value) => {
    const result = refused(await verify(build({ "x-engine-timestamp": value })));
    // An empty header reads as absent, which is a different, equally safe, no.
    expect(["malformed-timestamp", "missing-metadata"]).toContain(result.reason);
  });

  it("accepts a timestamp at the edge of the window, both directions", async () => {
    const old = build({ "x-engine-timestamp": String(NOW - CLOCK_SKEW_MS) });
    const ahead = build({ "x-engine-timestamp": String(NOW + CLOCK_SKEW_MS) });
    expect((await verify(old)).ok).toBe(true);
    expect((await verify(ahead)).ok).toBe(true);
  });

  it("refuses a timestamp one millisecond outside the window", async () => {
    const stale = build({ "x-engine-timestamp": String(NOW - CLOCK_SKEW_MS - 1) });
    expect(refused(await verify(stale)).reason).toBe("timestamp-outside-window");
  });

  it("refuses a request from the future, not just a stale one", async () => {
    // A captured request parked for later is the attack this closes.
    const future = build({ "x-engine-timestamp": String(NOW + CLOCK_SKEW_MS + 1) });
    const result = refused(await verify(future));
    expect(result.reason).toBe("timestamp-outside-window");
    expect(result.status).toBe(401);
  });

  it.each([
    ["too short", "0123456789abcdef"],
    ["too long", `${NONCE}00`],
    ["upper case", NONCE.toUpperCase()],
    ["non-hex", "0123456789abcdef0123456789abcdeg"],
    ["uuid with dashes", "0123456789ab-cdef-0123456789abcd"],
    ["empty", ""],
  ])("refuses a malformed nonce (%s)", async (_label, value) => {
    const result = refused(await verify(build({ "x-engine-nonce": value })));
    expect(["malformed-nonce", "missing-metadata"]).toContain(result.reason);
  });

  it.each([
    ["too short", "abc"],
    ["too long", "a".repeat(65)],
    ["spaces", "req 01HQ8Z7Y4N"],
    ["path traversal", "../../etc/passwd"],
  ])("refuses a malformed request id (%s)", async (_label, value) => {
    expect(refused(await verify(build({ "x-engine-request-id": value }))).reason).toBe(
      "malformed-request-id",
    );
  });

  it("is defended twice over against padded and injected header values", () => {
    // Found by writing those two cases as request-level tests and watching
    // them fail: they cannot reach the verifier at all. `Headers` strips
    // surrounding whitespace to spec, so a padded timestamp arrives already
    // trimmed, and it refuses a value containing a newline outright, so
    // header injection never becomes our problem.
    //
    // The verifier's own strict patterns stay regardless. They are the layer
    // that holds if this code is ever called with headers from somewhere
    // other than a parsed HTTP request — and the digit-only timestamp rule is
    // doing real work either way, since "1e15" and "0x10" pass through
    // `Headers` untouched and are tested above.
    const headers = new Headers();
    headers.set("x-engine-timestamp", "  1765000000000  ");
    expect(headers.get("x-engine-timestamp")).toBe("1765000000000");
    expect(() => headers.set("x-engine-request-id", LF_INJECTION)).toThrow();
  });

  /* ----------------------------------------------------------- replay */

  it("refuses a replayed nonce", async () => {
    const store = openStore();
    expect((await verify(build(), { nonces: store })).ok).toBe(true);
    const second = refused(await verify(build(), { nonces: store }));
    expect(second.reason).toBe("replayed-nonce");
    expect(second.status).toBe(409);
  });

  it("claims the nonce against the Worker's clock, not the request's", async () => {
    // Otherwise a request stamped in the past buys itself a shorter retention
    // and a second life the moment that retention lapses.
    let claimedFor = 0;
    const store: NonceStore = {
      async claim(_nonce, expiresAt) {
        claimedFor = expiresAt;
        return true;
      },
    };
    await verify(build({ "x-engine-timestamp": String(NOW - CLOCK_SKEW_MS) }), { nonces: store });
    expect(claimedFor).toBe(NOW + NONCE_TTL_MS);
  });

  it("refuses when the replay store is unavailable", async () => {
    const broken: NonceStore = {
      claim() {
        return Promise.reject(new Error("D1 unreachable"));
      },
    };
    const result = refused(await verify(build(), { nonces: broken }));
    // Fail closed. An unavailable store must never read as a fresh nonce.
    expect(result.reason).toBe("nonce-store-unavailable");
    expect(result.status).toBe(503);
  });

  it("asks the store exactly once per request", async () => {
    let calls = 0;
    const counting: NonceStore = {
      async claim() {
        calls += 1;
        return true;
      },
    };
    await verify(build(), { nonces: counting });
    expect(calls).toBe(1);
  });
});

/* ------------------------------------------------------ the D1 store */

/**
 * A fake D1 that models the two behaviours this depends on: a batch runs as
 * one transaction in order, and `INSERT OR IGNORE` against a primary key
 * either inserts (changes 1) or does not (changes 0).
 *
 * The atomicity being modelled is SQLite's, not ours — that is the point of
 * pushing the claim into a single statement. What these tests prove is that
 * the store reads that guarantee correctly and reports one winner; they cannot
 * prove SQLite keeps its own promise, and they do not claim to.
 */
function fakeD1(options: { onBatch?: () => void; brokenMeta?: boolean } = {}) {
  const rows = new Map<string, number>();

  interface Pending {
    sql: string;
    values: unknown[];
  }

  const statement = (sql: string, values: unknown[] = []): D1StatementLike & Pending => ({
    sql,
    values,
    bind(...next: unknown[]) {
      return statement(sql, next);
    },
  });

  const db: D1Like = {
    prepare: (sql: string) => statement(sql),
    async batch(statements: D1StatementLike[]): Promise<D1ResultLike[]> {
      // The await is before the transaction, never inside it, exactly as a
      // real round trip is: the statements themselves do not interleave.
      options.onBatch?.();
      await Promise.resolve();

      const results: D1ResultLike[] = [];
      for (const raw of statements) {
        const { sql, values } = raw as unknown as Pending;
        if (sql.startsWith("DELETE")) {
          const cutoff = values[0] as number;
          let removed = 0;
          for (const [nonce, expiry] of rows) {
            if (expiry < cutoff) {
              rows.delete(nonce);
              removed += 1;
            }
          }
          results.push({ meta: { changes: removed } });
        } else {
          const [nonce, expiresAt] = values as [string, number];
          if (rows.has(nonce)) {
            results.push({ meta: { changes: 0 } });
          } else {
            rows.set(nonce, expiresAt);
            results.push({ meta: { changes: 1 } });
          }
        }
      }
      return options.brokenMeta ? results.map(() => ({})) : results;
    },
  };

  return { db, rows };
}

describe("d1NonceStore", () => {
  it("claims an unseen nonce", async () => {
    const { db, rows } = fakeD1();
    await expect(d1NonceStore(db).claim(NONCE, NOW + NONCE_TTL_MS)).resolves.toBe(true);
    expect(rows.get(NONCE)).toBe(NOW + NONCE_TTL_MS);
  });

  it("refuses the same nonce a second time", async () => {
    const store = d1NonceStore(fakeD1().db);
    await store.claim(NONCE, NOW + NONCE_TTL_MS);
    await expect(store.claim(NONCE, NOW + NONCE_TTL_MS)).resolves.toBe(false);
  });

  it("gives exactly one winner to concurrent duplicates", async () => {
    // The case a check-then-write implementation gets wrong, and the reason
    // the claim is a single statement rather than a read followed by a write.
    const { db } = fakeD1();
    const store = d1NonceStore(db);

    const attempts = await Promise.all(
      Array.from({ length: 12 }, () => store.claim(NONCE, NOW + NONCE_TTL_MS)),
    );

    expect(attempts.filter(Boolean)).toHaveLength(1);
    expect(attempts.filter((won) => !won)).toHaveLength(11);
  });

  it("lets concurrent distinct nonces all through", async () => {
    const store = d1NonceStore(fakeD1().db);
    const nonces = Array.from({ length: 8 }, (_, i) =>
      i.toString(16).repeat(32).slice(0, 32),
    );
    const attempts = await Promise.all(nonces.map((n) => store.claim(n, NOW + NONCE_TTL_MS)));
    expect(attempts.every(Boolean)).toBe(true);
  });

  it("sweeps expired rows in the same batch as the claim", async () => {
    const { db, rows } = fakeD1();
    const store = d1NonceStore(db);
    rows.set("a".repeat(32), NOW - NONCE_TTL_MS - 1);
    rows.set("b".repeat(32), NOW + NONCE_TTL_MS);

    await store.claim(NONCE, NOW + NONCE_TTL_MS);

    expect(rows.has("a".repeat(32))).toBe(false);
    expect(rows.has("b".repeat(32))).toBe(true);
  });

  it("uses one batch per claim, so the sweep cannot split the insert", async () => {
    let batches = 0;
    const { db } = fakeD1({ onBatch: () => (batches += 1) });
    await d1NonceStore(db).claim(NONCE, NOW + NONCE_TTL_MS);
    expect(batches).toBe(1);
  });

  it("throws when D1 answers without a change count", async () => {
    const { db } = fakeD1({ brokenMeta: true });
    await expect(d1NonceStore(db).claim(NONCE, NOW + NONCE_TTL_MS)).rejects.toThrow(
      /change count/,
    );
  });

  it("surfaces a store outage as a refusal, end to end", async () => {
    const db: D1Like = {
      prepare: () => ({ bind: () => ({ bind: () => ({}) as D1StatementLike }) }) as D1StatementLike,
      batch: () => Promise.reject(new Error("D1_ERROR: network")),
    };
    const result = refused(await verify(build(), { nonces: d1NonceStore(db) }));
    expect(result.reason).toBe("nonce-store-unavailable");
  });
});

/* -------------------------------------------------- the comparison */

describe("timingSafeEqual", () => {
  /*
    There is no timing assertion here, deliberately.

    A wall-clock test of a constant-time primitive is the kind of test that
    passes on a quiet laptop, fails in CI under load, and gets deleted within a
    month — leaving nothing behind. What can be checked honestly is that the
    comparison is *correct* over the shapes that break naive implementations,
    which is what follows. The timing argument is made in the implementation's
    own comment, where it belongs, and it is stated as what it is: a leak over
    data the attacker cannot predict, not a formal guarantee from WebCrypto.
  */

  it("accepts identical strings", async () => {
    await expect(timingSafeEqual(TOKEN, TOKEN)).resolves.toBe(true);
  });

  it.each([
    ["first character", `Z${TOKEN.slice(1)}`],
    ["last character", `${TOKEN.slice(0, -1)}Z`],
    ["middle character", `${TOKEN.slice(0, 20)}Z${TOKEN.slice(21)}`],
  ])("rejects a difference in the %s", async (_label, other) => {
    await expect(timingSafeEqual(TOKEN, other)).resolves.toBe(false);
  });

  it.each([
    ["shorter", TOKEN.slice(0, -1)],
    ["longer", `${TOKEN}x`],
    ["empty", ""],
    ["much longer", "x".repeat(10_000)],
  ])("rejects a %s string without consulting its length", async (_label, other) => {
    await expect(timingSafeEqual(TOKEN, other)).resolves.toBe(false);
  });

  it("rejects two different empty-ish values consistently", async () => {
    await expect(timingSafeEqual("", "")).resolves.toBe(true);
    await expect(timingSafeEqual("", " ")).resolves.toBe(false);
  });

  it("handles non-ASCII without throwing or truncating", async () => {
    await expect(timingSafeEqual("ünïcøde-tøken", "ünïcøde-tøken")).resolves.toBe(true);
    await expect(timingSafeEqual("ünïcøde-tøken", "unicode-token")).resolves.toBe(false);
  });

  it("is stable across repeated calls within an isolate", async () => {
    // The HMAC key is cached per isolate; a key regenerated per call would
    // still work, but this pins the behaviour either way.
    for (let i = 0; i < 5; i += 1) {
      await expect(timingSafeEqual(TOKEN, TOKEN)).resolves.toBe(true);
      await expect(timingSafeEqual(TOKEN, "wrong")).resolves.toBe(false);
    }
  });
});
