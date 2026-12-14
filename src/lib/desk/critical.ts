import type { JournalEvent } from "../types";
import type { DeskData } from "./types";

/**
 * The desk's one way to change its own state.
 *
 * Master 03.3 put the connectivity gate inside the Durable Object, on the
 * grounds that the component owning the book has to be the one deciding. This
 * file closes the other half of that argument: owning the book is worth
 * nothing if two requests can read it, decide against the same copy, and then
 * write over each other.
 *
 * A Durable Object serialises *deliveries*, not *transactions*. Its input gate
 * closes around storage operations, so a handler that does nothing but read
 * and write is safe for free. The desk's handlers were not that shape. The
 * tick reads the price feed — an outbound `fetch` — between loading the state
 * and saving it, and the command path writes the journal to D1 in the same
 * window. Both of those open the gate. A check-in arriving while a tick is
 * waiting on a quote would be loaded, applied, and then buried under the state
 * the tick had read before it ever happened: a heartbeat lost, and with the
 * connectivity gate in place, proposals refused for an outage that was not
 * real. The reverse ordering loses the tick's work instead.
 *
 * The proposal path already solved this for itself, inline. Rather than repeat
 * that in three places and rely on each of them remembering, every mutation
 * now goes through `mutateDesk`, which is small enough to state its own rule:
 *
 *   **load, decide and save inside the gate; do the slow I/O outside it.**
 *
 * Fetching quotes and writing journal rows stay outside, where they belong —
 * holding the desk shut across a network call to price a symbol would
 * serialise every request behind the slowest thing in the loop, and buy
 * nothing, because neither of them touches desk state.
 */

/**
 * A region no other event may be delivered inside.
 *
 * `ctx.blockConcurrencyWhile` in production. Passed in rather than reached
 * for, so the rule above can be tested without a Durable Object, and so a
 * caller cannot accidentally take the state path without taking the gate.
 */
export type Gate = <T>(fn: () => Promise<T>) => Promise<T>;

/** Where the desk's state is read from and written back to. */
export interface DeskStore {
  load: () => Promise<DeskData>;
  save: (data: DeskData) => Promise<void>;
}

/** What one step of work produced: the new state, and what to journal. */
export interface DeskStep {
  data: DeskData;
  events: JournalEvent[];
}

/**
 * Read the desk, change it, and write it back with nothing in between.
 *
 * `step` is given the state as it is **inside** the gate, never a copy the
 * caller loaded earlier — that copy is exactly the stale read this exists to
 * prevent, and a caller holding one has no way to know it has gone out of
 * date. For the same reason `step` must be synchronous: an `await` in the
 * middle of a decision would open the gate again and undo the whole point.
 *
 * The events come back unwritten. The journal lives in D1, a different store
 * that cannot join this write, so the caller appends them afterwards. The
 * ordering is the safe one and matches the proposal path: state first, so a
 * failure can lose a journal row but never open a position twice.
 */
export async function mutateDesk(
  gate: Gate,
  store: DeskStore,
  step: (data: DeskData) => DeskStep,
): Promise<DeskStep> {
  return gate(async () => {
    const before = await store.load();
    const after = step(before);
    await store.save(after.data);
    return after;
  });
}

/**
 * A gate that serialises, for anything that is not a Durable Object.
 *
 * Used by the tests, and by any future caller that has to hold this
 * invariant without workerd underneath it. Each call waits for the previous
 * one to settle, which is the property `blockConcurrencyWhile` gives us in
 * production; failures do not poison the queue.
 */
export function serialGate(): Gate {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };
}
