"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { connectivity, DEGRADED_TEXT, degradedReason, engineState } from "@/lib/desk/engine";
import { INITIAL_ENGINE_STATE } from "@/lib/engine/types";
import type { EngineConnectivity } from "@/lib/engine/types";
import { useDesk } from "@/lib/store/useDesk";

/**
 * The desk's engine, and the one control that changes where entries come from.
 *
 * Four things are deliberately kept apart here, because conflating any two of
 * them misleads an operator at exactly the wrong moment:
 *
 *  - whether the desk is BOUND, which is a configuration choice;
 *  - whether the engine is CONNECTED, which is a fact about a laptop;
 *  - whether a PROPOSAL is available, which is neither of the above;
 *  - whether the desk is TRADING, which is the bot's own state.
 *
 * A connected engine does not mean a trade is coming. A bound desk with no
 * proposal has not stopped — it is managing its open positions exactly as
 * before and simply opening nothing new. The copy below says each of those in
 * its own words rather than collapsing them into one green light.
 *
 * Everything on this panel describes simulated trading. Binding changes which
 * component proposes a paper entry; it does not make any of it real, and no
 * control here can reach a broker.
 */

const LINK_TEXT: Record<EngineConnectivity, { label: string; tone: string; detail: string }> = {
  unconfigured: {
    label: "Not configured",
    tone: "text-subtle",
    detail: "No agent token is set on the server, so no engine can check in.",
  },
  "never-seen": {
    label: "Never checked in",
    tone: "text-subtle",
    detail: "No engine has ever contacted this desk.",
  },
  connected: {
    label: "Connected",
    tone: "text-long",
    detail: "The engine checked in recently.",
  },
  stale: {
    label: "Stale",
    tone: "text-warn",
    detail: "The engine has missed its last check-in.",
  },
  absent: {
    label: "Absent",
    tone: "text-short",
    detail: "The engine has stopped checking in.",
  },
};

function when(ms: number | null): string {
  if (ms === null) return "never";
  const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  return `${Math.round(seconds / 3600)}h ago`;
}

export function EnginePanel() {
  const engine = useDesk((s) => s.engine) ?? INITIAL_ENGINE_STATE;
  const botState = useDesk((s) => s.botState);
  const setEngineBinding = useDesk((s) => s.setEngineBinding);
  const [confirming, setConfirming] = useState(false);

  const state = engineState({ engine } as Parameters<typeof engineState>[0]);
  const now = Date.now();
  const link = connectivity(state, now);
  const degraded = state.bound ? degradedReason(state, now) : null;
  const last = state.last;

  const target = !state.bound;

  return (
    <section className="rounded-xl border border-line bg-surface p-4" aria-labelledby="engine-heading">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 id="engine-heading" className="text-[13px] font-semibold text-fg">
            Engine
          </h3>
          <p className="text-[11px] text-subtle">
            Where this desk&rsquo;s new paper entries come from. Simulated in every case.
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-md px-2 py-1 text-[10.5px] font-semibold",
            state.bound ? "bg-accent-soft text-accent" : "bg-surface-2 text-muted",
          )}
        >
          {state.bound ? "Bound" : "Unbound"}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[11.5px]">
        <div>
          <dt className="text-subtle">Engine link</dt>
          <dd className={cn("font-semibold", LINK_TEXT[link].tone)}>{LINK_TEXT[link].label}</dd>
        </div>
        <div>
          <dt className="text-subtle">Last check-in</dt>
          <dd className="font-semibold text-fg">{when(state.lastSeenAt)}</dd>
        </div>
        <div>
          <dt className="text-subtle">Entry source</dt>
          <dd className="font-semibold text-fg">
            {state.bound ? "Engine proposals" : "Built-in simulator"}
          </dd>
        </div>
        <div>
          <dt className="text-subtle">Last proposal</dt>
          <dd className="font-semibold text-fg">{last ? when(last.receivedAt) : "none"}</dd>
        </div>
      </dl>

      <p className="mt-2 text-[11px] text-subtle">{LINK_TEXT[link].detail}</p>

      {last && (
        <div className="mt-3 rounded-lg border border-line bg-surface-2 p-3 text-[11.5px]">
          <p className="font-semibold text-fg">
            {last.symbol} {last.direction === "long" ? "long" : "short"} &middot;{" "}
            {last.outcome.kind === "accepted" ? (
              <span className="text-long">Accepted</span>
            ) : (
              <span className="text-short">Refused</span>
            )}
          </p>
          <p className="mt-1 text-subtle">
            {last.outcome.kind === "accepted"
              ? `Opened ${last.outcome.positionIds.length} simulated order(s) at ${last.outcome.entryPrice}${
                  last.outcome.entrySource === "sim-mid"
                    ? " (modelled price — no broker feed configured)"
                    : ""
                }.`
              : last.outcome.detail}
          </p>
        </div>
      )}

      {/* The distinction the whole panel exists to make. */}
      {state.bound && degraded && (
        <p className="mt-3 rounded-lg border border-warn/30 bg-warn/10 p-3 text-[11.5px] text-warn">
          {DEGRADED_TEXT[degraded]} Open positions are still being managed, and stops and targets
          are still being evaluated.
        </p>
      )}

      {state.bound && !degraded && botState !== "Running" && (
        <p className="mt-3 text-[11.5px] text-subtle">
          The bot is {botState.toLowerCase()}. Proposals are refused while it is not running.
        </p>
      )}

      {/* --- the control ------------------------------------------------ */}

      {!confirming ? (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="mt-4 w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-[12px] font-semibold text-fg transition hover:bg-surface"
        >
          {state.bound ? "Release this desk from the engine" : "Bind this desk to the engine"}
        </button>
      ) : (
        <div className="mt-4 rounded-lg border border-accent/40 bg-accent-soft/40 p-3">
          <p className="text-[12px] font-semibold text-fg">
            {target ? "Bind this desk?" : "Release this desk?"}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-[11.5px] text-muted">
            {target ? (
              <>
                <li>The desk will stop using the built-in simulated signal generator.</li>
                <li>New simulated entries will require a valid engine proposal.</li>
                <li>
                  If the engine disconnects, open positions keep being managed and nothing new is
                  opened.
                </li>
              </>
            ) : (
              <>
                <li>The built-in simulated signal generator becomes active again.</li>
                <li>This changes the source of new paper entries.</li>
                <li>Engine proposals sent to this desk will be refused.</li>
              </>
            )}
          </ul>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setEngineBinding(target);
                setConfirming(false);
              }}
              className="flex-1 rounded-lg bg-accent px-3 py-2 text-[12px] font-semibold text-white transition hover:opacity-90"
            >
              {target ? "Bind desk" : "Release desk"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-[12px] font-semibold text-muted transition hover:text-fg"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <p className="mt-3 text-[10.5px] text-subtle">
        Paper Trading &middot; Simulated. Binding changes which component proposes an entry. No
        control on this page places a real order.
      </p>
    </section>
  );
}
