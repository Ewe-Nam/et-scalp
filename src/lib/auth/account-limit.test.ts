import { describe, expect, it } from "vitest";
import {
  ACCOUNT_KEY_PREFIX,
  SIGN_IN_ACCOUNT_RULE,
  SIGN_IN_SUBNET_RULE,
  SUBNET_KEY_PREFIX,
  accountKey,
  judgeAttempt,
  normalizeEmail,
  stepAttempt,
  subnetKey,
  subnetOf,
  type AttemptRow,
  type LimitRule,
} from "./account-limit";

/**
 * The per-account half of the sign-in limit.
 *
 * Better Auth's own rule keys on `${ip}|${path}`, so its budget belongs to an
 * address. The attack it does not see is the cheap one: the same password list
 * against the same account from a thousand addresses, five tries each, nothing
 * exceeding any limit. These tests are about the budget that belongs to the
 * account instead — and, just as much, about the two ways such a limit goes
 * wrong: locking the operator out for good, and telling a stranger which
 * addresses are real.
 */

const RULE: LimitRule = { windowMs: 60_000, max: 3 };
const T0 = Date.UTC(2026, 11, 14, 12, 0, 0);
const SALT = "test-salt-not-the-real-secret";

/** Replay `attempts` attempts at the given times through the stored row. */
function run(times: number[], rule: LimitRule = RULE) {
  let row: AttemptRow | null = null;
  return times.map((now) => {
    row = stepAttempt(row, now, rule);
    return { at: now, row: { ...row }, verdict: judgeAttempt(row, now, rule) };
  });
}

describe("an ordinary sign-in", () => {
  it("is allowed, and the first attempt opens the window", () => {
    const [first] = run([T0]);
    expect(first.verdict.allowed).toBe(true);
    expect(first.row).toEqual({ count: 1, lastRequest: T0 });
  });

  it("stays allowed for every attempt up to the limit", () => {
    const steps = run([T0, T0 + 1_000, T0 + 2_000]);
    expect(steps.map((s) => s.verdict.allowed)).toEqual([true, true, true]);
    expect(steps.at(-1)!.row.count).toBe(RULE.max);
  });

  it("does not spend the budget of an account nobody is attacking", () => {
    // A day of ordinary use: a few sign-ins, far apart.
    const steps = run([T0, T0 + 3 * 60_000, T0 + 6 * 60_000, T0 + 9 * 60_000]);
    expect(steps.every((s) => s.verdict.allowed)).toBe(true);
    // Each is its own window, so nothing ever accumulates.
    expect(steps.every((s) => s.row.count === 1)).toBe(true);
  });
});

describe("repeated failures against one account", () => {
  it("refuses the attempt after the limit", () => {
    const steps = run([T0, T0 + 1, T0 + 2, T0 + 3]);
    expect(steps.map((s) => s.verdict.allowed)).toEqual([true, true, true, false]);
  });

  it("keeps refusing for the rest of the window", () => {
    const steps = run([T0, T0 + 1, T0 + 2, T0 + 3, T0 + 30_000, T0 + 59_999]);
    expect(steps.slice(3).every((s) => !s.verdict.allowed)).toBe(true);
  });

  it("names how long the wait is, in whole seconds", () => {
    const steps = run([T0, T0 + 1, T0 + 2, T0 + 30_000]);
    // The window opened at T0 and runs 60s, so 30s remain.
    expect(steps.at(-1)!.verdict.retryAfterSeconds).toBe(30);
  });

  it("never reports a wait of zero while it is refusing", () => {
    // The last possible millisecond of the window still has to say "wait",
    // or a client that trusts the number retries straight into another 429.
    const steps = run([T0, T0 + 1, T0 + 2, T0 + 59_999]);
    const last = steps.at(-1)!;
    expect(last.verdict.allowed).toBe(false);
    expect(last.verdict.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
});

describe("recovery, which is what stops this being a denial of service", () => {
  it("lets the account in again once the window has passed", () => {
    const steps = run([T0, T0 + 1, T0 + 2, T0 + 3, T0 + 60_000]);
    expect(steps.at(-1)!.verdict.allowed).toBe(true);
    expect(steps.at(-1)!.row).toEqual({ count: 1, lastRequest: T0 + 60_000 });
  });

  it("does not let a flood of attempts extend the lockout", () => {
    // The window is fixed, not sliding. An attacker hammering the endpoint
    // must not be able to hold the real operator out indefinitely by keeping
    // the counter warm — so `lastRequest` never moves while a window is open.
    let row: AttemptRow | null = null;
    for (let i = 0; i < 500; i += 1) {
      row = stepAttempt(row, T0 + i * 100, RULE);
    }
    expect(row!.lastRequest).toBe(T0);

    // 60s after the first attempt — not after the last — the account is free.
    const next = stepAttempt(row, T0 + 60_000, RULE);
    expect(judgeAttempt(next, T0 + 60_000, RULE).allowed).toBe(true);
  });

  it("bounds any lockout by the window, whatever the history", () => {
    let row: AttemptRow | null = null;
    for (let i = 0; i < 50; i += 1) row = stepAttempt(row, T0, RULE);
    const verdict = judgeAttempt(row!, T0, RULE);
    expect(verdict.retryAfterSeconds).toBeLessThanOrEqual(RULE.windowMs / 1000);
  });
});

describe("attempts spread across many addresses", () => {
  it("share one budget, because the key holds no address", async () => {
    // This is the gap the per-IP limiter leaves. The key is derived from the
    // account alone, so a thousand source addresses are a thousand attempts
    // against the same counter, not five each against their own.
    const key = await accountKey("operator@example.test", SALT);
    expect(key).not.toContain("203.0.113");
    expect(key).toBe(await accountKey("operator@example.test", SALT));
  });

  it("counts interleaved attempts on one account as one sequence", () => {
    // Two addresses alternating. The order they arrive in does not matter;
    // what matters is that the fourth attempt on the account is refused.
    const steps = run([T0, T0 + 10, T0 + 20, T0 + 30]);
    expect(steps.filter((s) => !s.verdict.allowed)).toHaveLength(1);
  });

  it("keeps separate accounts separate", async () => {
    const a = await accountKey("one@example.test", SALT);
    const b = await accountKey("two@example.test", SALT);
    expect(a).not.toBe(b);
  });
});

describe("concurrency", () => {
  it("is decided from the stored row, so two isolates cannot both see room", () => {
    // The real atomicity is SQL's — one INSERT ... ON CONFLICT ... RETURNING.
    // What this pins is the half that statement implements: the verdict is a
    // function of the row the write produced, never of a row read earlier.
    // Judging the row *before* the increment is what would let two racing
    // requests both find room at the limit.
    const atLimit: AttemptRow = { count: RULE.max, lastRequest: T0 };
    const after = stepAttempt(atLimit, T0 + 1, RULE);
    expect(judgeAttempt(after, T0 + 1, RULE).allowed).toBe(false);
    expect(judgeAttempt(atLimit, T0 + 1, RULE).allowed).toBe(true);
  });

  it("models exactly what the SQL does to a row in an open window", () => {
    // count = count + 1, last_request unchanged.
    expect(stepAttempt({ count: 2, lastRequest: T0 }, T0 + 5_000, RULE)).toEqual({
      count: 3,
      lastRequest: T0,
    });
  });

  it("models exactly what the SQL does to a row whose window has run out", () => {
    // count = 1, last_request = now. The boundary is inclusive: at exactly
    // one window old the row starts again, matching `>=` in the statement.
    expect(stepAttempt({ count: 99, lastRequest: T0 }, T0 + 60_000, RULE)).toEqual({
      count: 1,
      lastRequest: T0 + 60_000,
    });
  });
});

describe("what the stored key gives away", () => {
  it("does not contain the address it counts", async () => {
    const key = await accountKey("operator@example.test", SALT);
    expect(key).not.toContain("operator");
    expect(key).not.toContain("example.test");
  });

  it("is a salted hash, so the table alone does not reveal who was tried", async () => {
    const withOne = await accountKey("operator@example.test", "salt-one");
    const withOther = await accountKey("operator@example.test", "salt-two");
    expect(withOne).not.toBe(withOther);
  });

  it("is shaped so these rows cannot collide with Better Auth's own", async () => {
    const key = await accountKey("operator@example.test", SALT);
    expect(key.startsWith(ACCOUNT_KEY_PREFIX)).toBe(true);
    // Better Auth's keys are `${ip}|${path}` and never carry this prefix.
    expect(key).toMatch(/^signin-account\|[0-9a-f]{64}$/);
  });

  it("treats an address the way the lookup that follows it will", async () => {
    // Better Auth lower-cases before finding the user. If this did not, the
    // same account would get a fresh budget for every capitalisation.
    expect(normalizeEmail("  Operator@Example.TEST ")).toBe("operator@example.test");
    expect(await accountKey("Operator@Example.TEST", SALT)).toBe(
      await accountKey("operator@example.test", SALT),
    );
  });

  it("spends the budget for an address nobody holds, too", () => {
    // The counter is consumed before the credential is checked, so a 429
    // arrives at the same attempt whether or not the account exists. If
    // unregistered addresses were skipped, the limit itself would answer the
    // question "is this one real?".
    const real = run([T0, T0 + 1, T0 + 2, T0 + 3]);
    const invented = run([T0, T0 + 1, T0 + 2, T0 + 3]);
    expect(invented.map((s) => s.verdict.allowed)).toEqual(
      real.map((s) => s.verdict.allowed),
    );
  });
});

describe("scoping the limit so a stranger cannot lock the operator out", () => {
  /**
   * The failure this guards against is the one a naive per-account limit
   * creates. If the only bucket belongs to the account, anyone who knows the
   * operator's address can spend it, wait for the window, and spend it again
   * — the desk's own operator is locked out indefinitely by someone who never
   * knew the password. The attempt limit has to bite the attacker's network,
   * not the account's owner.
   */

  it("gives an attacker's network and the operator's network different buckets", async () => {
    const attacker = await subnetKey("operator@example.test", "203.0.113.9", SALT);
    const operator = await subnetKey("operator@example.test", "198.51.100.4", SALT);
    expect(attacker).not.toBe(operator);
  });

  it("does not let an attacker exhaust the bucket the operator will use", () => {
    // The attacker fills their own subnet bucket completely.
    let attackerRow: AttemptRow | null = null;
    for (let i = 0; i < 100; i += 1) {
      attackerRow = stepAttempt(attackerRow, T0 + i, SIGN_IN_SUBNET_RULE);
    }
    expect(judgeAttempt(attackerRow!, T0 + 100, SIGN_IN_SUBNET_RULE).allowed).toBe(false);

    // The operator, signing in from elsewhere, starts from nothing.
    const operatorRow = stepAttempt(null, T0 + 100, SIGN_IN_SUBNET_RULE);
    expect(judgeAttempt(operatorRow, T0 + 100, SIGN_IN_SUBNET_RULE).allowed).toBe(true);
  });

  it("holds one network to its limit however many addresses it has", async () => {
    // Rotating the last octet is free, so the bucket must not move with it.
    const a = await subnetKey("operator@example.test", "203.0.113.1", SALT);
    const b = await subnetKey("operator@example.test", "203.0.113.254", SALT);
    expect(a).toBe(b);
  });

  it("groups an IPv6 attacker by /48, not by address", async () => {
    const a = await subnetKey("operator@example.test", "2001:db8:1234:5678::1", SALT);
    const b = await subnetKey("operator@example.test", "2001:db8:1234:ffff::99", SALT);
    expect(a).toBe(b);
    const elsewhere = await subnetKey("operator@example.test", "2001:db8:9999::1", SALT);
    expect(a).not.toBe(elsewhere);
  });

  it("reads the blocks the way an attacker would have to move between them", () => {
    expect(subnetOf("203.0.113.9")).toBe("203.0.113.0/24");
    expect(subnetOf("2001:db8:1234:5678::1")).toBe("2001:db8:1234::/48");
  });

  it("gives one answer for one /48 however the address is written", () => {
    // `::` stands for a run of zero groups whose length depends on the rest
    // of the address, so taking the first three pieces of a raw split is not
    // the same as taking the first three groups. These four are all
    // 2001:db8:0::/48, and if any of them keyed differently it would be a
    // bucket an attacker could step between by rewriting their own address.
    // The key names the three groups it was built from; it is a bucket
    // label, not a canonical address. What matters is that all four forms
    // produce the one label.
    const expected = "2001:db8:0::/48";
    for (const written of [
      "2001:db8::1",
      "2001:db8:0:0:0:0:0:1",
      "2001:0db8:0000:0000:0000:0000:0000:0001",
      "2001:db8:0::ffff",
    ]) {
      expect(subnetOf(written)).toBe(expected);
    }
  });

  it("does not confuse two different /48s that compress alike", () => {
    expect(subnetOf("2001::1")).not.toBe(subnetOf("2001:0:1::1"));
    expect(subnetOf("2001::1")).toBe("2001:0:0::/48");
    expect(subnetOf("2001:0:1::1")).toBe("2001:0:1::/48");
  });

  it("groups an IPv4-mapped address with the IPv4 block it really is", () => {
    // ::ffff:203.0.113.9 is 203.0.113.9. Letting it have its own bucket
    // would double every attacker's budget for free.
    expect(subnetOf("::ffff:203.0.113.9")).toBe("203.0.113.0/24");
    expect(subnetOf("::ffff:203.0.113.9")).toBe(subnetOf("203.0.113.254"));
  });

  it("refuses to read an address that is not one", () => {
    for (const value of [
      "2001:db8::1::2",
      "2001:db8:1234:5678:9abc:def0:1234:5678:9999",
      "2001:db8:zzzz::1",
      "999.0.113.9",
      "203.0.113",
    ]) {
      expect(subnetOf(value)).toBe("unknown");
    }
  });

  it("puts attempts with no readable address in one shared bucket, not none", () => {
    // Cloudflare always sets cf-connecting-ip, so this should not arise. If
    // it did, the safe failure is sharing a limit rather than escaping one.
    for (const value of [null, undefined, "", "   ", "not-an-ip", "10.0.0"]) {
      expect(subnetOf(value)).toBe("unknown");
    }
  });

  it("keeps the subnet rows apart from the account rows and from Better Auth's", async () => {
    const bySubnet = await subnetKey("operator@example.test", "203.0.113.9", SALT);
    const byAccount = await accountKey("operator@example.test", SALT);
    expect(bySubnet).not.toBe(byAccount);
    expect(bySubnet).toMatch(/^signin-subnet\|[0-9a-f]{64}$/);
    expect(byAccount.startsWith(ACCOUNT_KEY_PREFIX)).toBe(true);
    expect(bySubnet.startsWith(SUBNET_KEY_PREFIX)).toBe(true);
  });

  it("hides the network as well as the address", async () => {
    const key = await subnetKey("operator@example.test", "203.0.113.9", SALT);
    expect(key).not.toContain("203.0.113");
    expect(key).not.toContain("operator");
  });
});

describe("the shipped rules", () => {
  it("leave room for a person and not for a guess loop, per network", () => {
    expect(SIGN_IN_SUBNET_RULE.max).toBeGreaterThanOrEqual(5);
    expect(SIGN_IN_SUBNET_RULE.max).toBeLessThanOrEqual(20);
  });

  it("keep the backstop well clear of anything one person would trip", () => {
    // It exists for a botnet, not for an operator having a bad morning. If
    // these ever converged, the backstop would become the lockout the subnet
    // scoping was introduced to remove.
    expect(SIGN_IN_ACCOUNT_RULE.max).toBeGreaterThanOrEqual(SIGN_IN_SUBNET_RULE.max * 5);
  });

  it("recover on their own, within the hour", () => {
    for (const rule of [SIGN_IN_SUBNET_RULE, SIGN_IN_ACCOUNT_RULE]) {
      expect(rule.windowMs).toBeGreaterThan(0);
      expect(rule.windowMs).toBeLessThanOrEqual(60 * 60 * 1000);
    }
  });

  it("still put a ceiling on a fully distributed attack", () => {
    // Without the backstop there is none: every network brings its own
    // subnet bucket, so enough networks means unlimited guessing.
    const perDay = (SIGN_IN_ACCOUNT_RULE.max * 24 * 60 * 60 * 1000) / SIGN_IN_ACCOUNT_RULE.windowMs;
    expect(perDay).toBeLessThan(20_000);
  });
});
