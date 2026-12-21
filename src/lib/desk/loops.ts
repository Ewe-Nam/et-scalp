/**
 * Per-account loop state: the accessors, and the desk-wide rollup.
 *
 * Master 04B §5.4 replaces the desk's singular `botState` with one loop per
 * account. The point of a file of accessors, rather than reading
 * `data.accountLoops[id]` wherever it is wanted, is stated in §3 of the A4
 * brief: *"A missing, malformed or inconsistent account-loop record cannot
 * silently create an executable account. Unknown account IDs in the loop map
 * must not be treated as valid accounts."*
 *
 * Direct indexing cannot hold that line. A caller writing
 * `data.accountLoops?.[id] ?? defaultLoop(id)` has, in one expression,
 * invented an executable account out of a key that is not in
 * `data.accounts` at all. So every read goes through `loopFor`, which
 * resolves against the authoritative account collection first and treats a
 * record it cannot vouch for as absent.
 *
 * Nothing here widens anything. A loop says whether an account is *trying*
 * to trade; whether it *may* is still decided by the A2 eligibility gate,
 * provider policy, the assignment's compliance blocks and the risk
 * resolution, none of which this file touches.
 */

import type { BotState, BrokerAccount } from "../types";
import type { StrategyAssignment } from "../strategy/assignment";
import type { AccountLoopState, DeskData, LoopHaltReason } from "./types";

/**
 * A loop record for an account that has none yet.
 *
 * Deliberately `Paused`, never `Running`. A4 §7 forbids migration from
 * starting every account because the old desk-wide state happened to say
 * `Running`, and the same reasoning applies to an account added later: a new
 * account begins by not trading, and an operator starts it.
 */
export function freshLoop(account: BrokerAccount, now: number): AccountLoopState {
  return {
    accountId: account.id,
    botState: "Paused",
    assignmentIds: [],
    connection: account.status,
    lastHeartbeat: now,
    halt: null,
    dailyAnchor: now,
  };
}

/**
 * This account's loop, or null.
 *
 * Null for three distinct situations, all of which mean the same thing to a
 * caller — there is no loop here that may be executed:
 *
 *  - the desk has no `accountLoops` at all (a v1 blob, pre-migration);
 *  - there is no record under this key;
 *  - the record's own `accountId` disagrees with the key it is filed under,
 *    which is a corrupted or hand-edited blob and must not be trusted to say
 *    which account it belongs to.
 *
 * It does **not** check that the account exists: callers that need that use
 * `accountLoops`, which resolves against `data.accounts`. Splitting the two
 * keeps this usable from the reducer, which is sometimes mid-edit on the
 * account list.
 */
export function loopFor(data: DeskData, accountId: string): AccountLoopState | null {
  const loop = data.accountLoops?.[accountId];
  if (!loop) return null;
  // A record filed under a key it disagrees with cannot be trusted to be
  // about either account. A4 §3: a loop cannot manage another account's
  // state, and this is the read that would otherwise let it.
  if (loop.accountId !== accountId) return null;
  // And a key that names no account is not an account. A4 §3: "unknown
  // account IDs in the loop map must not be treated as valid accounts" —
  // the point being that a leftover or injected key must not become an
  // executable destination just by existing.
  if (!data.accounts.some((a) => a.id === accountId)) return null;
  return loop;
}

/** One account and its loop, for the callers that need both. */
export interface AccountLoop {
  account: BrokerAccount;
  loop: AccountLoopState;
}

/**
 * Every account that has a usable loop, in a deterministic order.
 *
 * Driven by `data.accounts`, not by `Object.keys(data.accountLoops)`. Two
 * things fall out of that choice, and both are requirements rather than
 * conveniences:
 *
 *  - **Iteration order is deterministic** — A4 §4 asks for *"deterministic
 *    iteration over account loops"*, and the stored account order is the
 *    desk's own, stable across reloads, and the order the operator sees.
 *  - **An unknown account id in the loop map is unreachable.** A key with no
 *    matching account is never visited, so it cannot be processed, cannot
 *    open anything, and cannot contribute to the rollup.
 */
export function accountLoops(data: DeskData): AccountLoop[] {
  const out: AccountLoop[] = [];
  for (const account of data.accounts) {
    const loop = loopFor(data, account.id);
    if (loop) out.push({ account, loop });
  }
  return out;
}

/** Loop records filed under a key that is not an account of this desk. */
export function orphanLoopKeys(data: DeskData): string[] {
  const known = new Set(data.accounts.map((a) => a.id));
  return Object.keys(data.accountLoops ?? {})
    .filter((id) => !known.has(id))
    .sort();
}

/** Is this account's loop asking to take new entries? */
export function loopRunning(loop: AccountLoopState): boolean {
  return loop.botState === "Running" && loop.halt === null;
}

/**
 * The desk-wide `botState`, as a truthful rollup of the accounts.
 *
 * A4 §5 requires the aggregation rules to be stated rather than implied, so
 * here they are, in precedence order:
 *
 *  1. **`Error`** if any account's loop is in error. A fault on one account
 *     is the loudest thing the desk has to say, and hiding it behind three
 *     healthy accounts is how an operator misses it.
 *  2. **`Running`** if any account is running and unhalted. "The desk is
 *     running" is true when anything on it is.
 *  3. **`Paused`** if any account is paused, halted, or running-but-halted.
 *  4. **`Stopped`** otherwise — including a desk with no accounts at all.
 *
 * A halted running account rolls up as `Paused`, not `Running`: it is not
 * taking entries, and saying it is would make the desk header disagree with
 * the account that stopped.
 *
 * This value is for display and for scheduling. It is never read back as the
 * authority for whether a given account may trade — that is `loopRunning` on
 * that account's own loop, and A4 §3 is explicit that the rollup must not
 * substitute for it.
 */
export function rollupBotState(data: DeskData): BotState {
  const loops = accountLoops(data);
  if (loops.length === 0) return "Stopped";

  let running = false;
  let paused = false;
  for (const { loop } of loops) {
    if (loop.botState === "Error") return "Error";
    if (loopRunning(loop)) running = true;
    else if (loop.botState === "Running" || loop.botState === "Paused") paused = true;
  }
  if (running) return "Running";
  if (paused) return "Paused";
  return "Stopped";
}

/** Replace one account's loop, leaving every other account untouched. */
export function withLoop(
  data: DeskData,
  accountId: string,
  patch: Partial<Omit<AccountLoopState, "accountId">>,
): DeskData {
  const loop = loopFor(data, accountId);
  if (!loop) return data;
  return {
    ...data,
    accountLoops: { ...data.accountLoops, [accountId]: { ...loop, ...patch, accountId } },
  };
}

/**
 * Stop one account, and only that account.
 *
 * The isolation requirement of A4 §5 reduced to a function: a halt is written
 * into one key of `accountLoops` and nothing else is read or written. There
 * is deliberately no "halt the desk" counterpart — escalation to other
 * accounts would have to be written out account by account by a rule that
 * declares itself global, which Master 04B §7.3.2 requires and A4 does not
 * introduce.
 *
 * An account that is already halted keeps its original `since`, so a limit
 * that keeps binding does not look like a fresh event every tick.
 */
export function haltLoop(
  data: DeskData,
  accountId: string,
  reason: LoopHaltReason,
  message: string,
  now: number,
): DeskData {
  const loop = loopFor(data, accountId);
  if (!loop) return data;
  if (loop.halt?.reason === reason) return data;
  return withLoop(data, accountId, { halt: { reason, message, since: now } });
}

/** Lift a halt from one account. */
export function clearHalt(data: DeskData, accountId: string): DeskData {
  const loop = loopFor(data, accountId);
  if (!loop?.halt) return data;
  return withLoop(data, accountId, { halt: null });
}

/**
 * Bring the loop map back in step with the account list.
 *
 * Called after any command that adds or removes an account. Three rules:
 *
 *  - a new account gets a fresh, **paused** loop;
 *  - a removed account's loop is dropped, so it cannot linger as an orphan
 *    and cannot be inherited by a different account that is later given the
 *    same id;
 *  - an existing account's loop is left exactly as it is.
 *
 * The second rule is why re-adding an account cannot inherit stale state:
 * there is nothing left to inherit, because removal took the loop with it.
 */
export function syncLoops(data: DeskData, now: number): DeskData {
  if (data.accountLoops === undefined) return data;

  const next: Record<string, AccountLoopState> = {};
  let changed = false;

  for (const account of data.accounts) {
    const existing = loopFor(data, account.id);
    if (existing) next[account.id] = existing;
    else {
      next[account.id] = freshLoop(account, now);
      changed = true;
    }
  }

  if (!changed && Object.keys(next).length === Object.keys(data.accountLoops).length) return data;
  return { ...data, accountLoops: next };
}

/**
 * Put every account's loop into one state.
 *
 * The desk-wide Run / Pause / Stop control, expressed over the accounts it
 * now has to move: `botState` is a rollup, so writing it directly would
 * write a derived value and the button would read back as whatever the
 * accounts said on the next tick.
 *
 * Starting also lifts halts. An operator pressing Run after dealing with a
 * loss limit means to resume, and a halt left standing would make the
 * control silently do nothing. Stopping and pausing leave halts alone, so
 * the reason an account stopped survives being paused.
 *
 * An account-scoped version of this control belongs with the per-account
 * UI, which is Phase A7; this one has always meant the whole desk.
 */
export function setAllLoops(data: DeskData, state: BotState, now: number): DeskData {
  let next = data;
  for (const { account } of accountLoops(data)) {
    next = withLoop(next, account.id, {
      botState: state,
      lastHeartbeat: now,
      ...(state === "Running" ? { halt: null } : {}),
    });
  }
  return { ...next, botState: rollupBotState(next) };
}

/**
 * The assignment ids each account's loop should be carrying.
 *
 * Real assignment records only. A legacy account — one named in a strategy's
 * `accountIds` with no assignment of its own — contributes nothing here, and
 * is resolved at routing time through the legacy compatibility path instead.
 * Master 04E §3.4 forbids manufacturing an assignment id for it, and an id in
 * this list that pointed at no record would be exactly that.
 */
export function syncAssignmentIds(data: DeskData, assignments: readonly StrategyAssignment[]): DeskData {
  if (data.accountLoops === undefined) return data;

  const byAccount = new Map<string, string[]>();
  for (const a of assignments) {
    const ids = byAccount.get(a.accountId);
    if (ids) ids.push(a.id);
    else byAccount.set(a.accountId, [a.id]);
  }

  let changed = false;
  const next: Record<string, AccountLoopState> = { ...data.accountLoops };
  for (const account of data.accounts) {
    const loop = loopFor(data, account.id);
    if (!loop) continue;
    const ids = (byAccount.get(account.id) ?? []).slice().sort();
    const same = ids.length === loop.assignmentIds.length && ids.every((v, i) => v === loop.assignmentIds[i]);
    if (same) continue;
    next[account.id] = { ...loop, assignmentIds: ids };
    changed = true;
  }

  return changed ? { ...data, accountLoops: next } : data;
}
