/**
 * When the engine last checked in.
 *
 * One row in D1 rather than anything in a Durable Object, for two reasons that
 * both come down to the same thing: this is not desk state. The poll route
 * writes it before any desk has been identified, and the status route reads it
 * for an operator who may have no desk running at all.
 *
 * Everything the agent reports about itself — its version, what it says it is
 * doing — is untrusted. It is length-capped on the way in, stored as given,
 * and used for nothing but display. No decision reads it.
 */

import {
  ENGINE_STALE_SECONDS,
  MAX_REPORTED_STRING,
  type AgentState,
  type EngineConnectivity,
  type EngineStatus,
} from "./types";
import type { D1Like } from "./verify";

/** There is one agent and one token, so there is one row. */
const ROW_ID = "default";

const AGENT_STATES: readonly AgentState[] = ["starting", "idle", "working", "degraded"];

/** Caps an agent-reported string, or drops it if it is not a string at all. */
function reported(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  return value.slice(0, MAX_REPORTED_STRING);
}

export interface HeartbeatRow {
  last_seen_at: number;
  agent_version: string | null;
  agent_state: string | null;
  poll_count: number;
}

/**
 * Records an accepted poll.
 *
 * Upsert rather than read-then-write: the count increments inside SQLite, so
 * two polls arriving together cannot both read the same value and write the
 * same successor.
 *
 * A failure here is logged and swallowed. That is the opposite of the nonce
 * store's posture and the difference is deliberate — a replay check that
 * cannot answer must refuse the request, but a heartbeat that cannot be
 * written is a cosmetic loss on a status page, and failing a correctly
 * authenticated poll over it would turn a display outage into a trading one.
 */
export async function recordHeartbeat(
  db: D1Like,
  now: number,
  agentVersion: unknown,
  agentState: unknown,
): Promise<void> {
  const version = reported(agentVersion);
  const state = AGENT_STATES.includes(agentState as AgentState) ? (agentState as AgentState) : null;

  try {
    await db.batch([
      db
        .prepare(
          "INSERT INTO engine_heartbeat (id, last_seen_at, agent_version, agent_state, poll_count)" +
            " VALUES (?, ?, ?, ?, 1)" +
            " ON CONFLICT(id) DO UPDATE SET" +
            " last_seen_at = excluded.last_seen_at," +
            " agent_version = excluded.agent_version," +
            " agent_state = excluded.agent_state," +
            " poll_count = engine_heartbeat.poll_count + 1",
        )
        .bind(ROW_ID, now, version, state),
    ]);
  } catch (error) {
    console.warn("[engine] heartbeat not recorded", error);
  }
}

/**
 * Turns a last-seen time into one of the five states the operator sees.
 *
 * Five rather than a boolean because "connected" and "useful" are different
 * questions, and an operator who cannot tell which one is false ends up
 * believing a quiet desk is a working one.
 */
export function classify(
  tokenConfigured: boolean,
  lastSeenAt: number | null,
  now: number,
): EngineConnectivity {
  if (!tokenConfigured) return "unconfigured";
  if (lastSeenAt === null) return "never-seen";
  const seconds = (now - lastSeenAt) / 1000;
  if (seconds <= ENGINE_STALE_SECONDS) return "connected";
  if (seconds <= ENGINE_STALE_SECONDS * 2) return "stale";
  return "absent";
}

/** The status an operator's desk shows. Never contains the token. */
export async function readStatus(
  db: D1Like | null,
  tokenConfigured: boolean,
  now: number,
): Promise<EngineStatus> {
  let row: HeartbeatRow | null = null;
  if (db) {
    try {
      const statement = db.prepare(
        "SELECT last_seen_at, agent_version, agent_state, poll_count FROM engine_heartbeat WHERE id = ?",
      ) as unknown as {
        bind(...values: unknown[]): { first<T>(): Promise<T | null> };
      };
      row = await statement.bind(ROW_ID).first<HeartbeatRow>();
    } catch (error) {
      // A status page that cannot read its own table should say "I do not
      // know", which is what a null row produces, rather than throw a 500 at
      // an operator who only asked whether their engine was up.
      console.warn("[engine] heartbeat not readable", error);
    }
  }

  const lastSeenAt = row ? row.last_seen_at : null;
  return {
    connectivity: classify(tokenConfigured, lastSeenAt, now),
    lastSeenAt,
    secondsSinceLastSeen: lastSeenAt === null ? null : Math.floor((now - lastSeenAt) / 1000),
    agentVersion: row?.agent_version ?? null,
    agentState: AGENT_STATES.includes(row?.agent_state as AgentState)
      ? (row!.agent_state as AgentState)
      : null,
    pollCount: row?.poll_count ?? 0,
    // Both false in Master 02, and typed as literally false so that turning
    // either on is a type error until the phase that is allowed to.
    ingestionEnabled: false,
    wouldOpenPositions: false,
  };
}
