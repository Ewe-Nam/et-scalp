"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useDesk } from "@/lib/store/useDesk";
import type { BotState } from "@/lib/types";
import type { Readiness } from "@/lib/risk/readiness";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { PreflightChecklist } from "@/components/bot/PreflightChecklist";
import { PauseIcon, PlayIcon, PowerIcon, StopIcon } from "@/components/shell/Icons";
import { cn } from "@/lib/cn";

type Action = "start" | "pause" | "resume" | "stop" | "emergency" | "close-all" | null;

/** Fixed order, so the "confirmations off" line reads the same every time. */
const ACTION_ORDER = ["start", "pause", "resume", "stop", "emergency", "close-all"] as const;

const ACTION_LABEL: Record<Exclude<Action, null>, string> = {
  start: "Start",
  pause: "Pause",
  resume: "Resume",
  stop: "Stop",
  emergency: "Emergency stop",
  "close-all": "Close all",
};

/**
 * Which set of controls the desk is currently offering. Derived from the real
 * bot state rather than rendering every button and disabling most of them.
 */
type Mode = "blocked" | "ready" | "running" | "paused" | "error";

function modeFor(botState: BotState, ready: boolean): Mode {
  if (botState === "Running") return "running";
  if (botState === "Error") return "error";
  if (botState === "Paused") return "paused";
  if (!ready) return "blocked";
  return "ready";
}

/**
 * The badge is the whole status report now. Each mode used to carry a
 * sentence of explanation under the buttons; the badge already says the same
 * thing in one word, and the sentences made a control panel read like a page.
 */
const MODE_COPY: Record<Mode, { badge: string; tone: "short" | "warn" | "long" | "neutral" }> = {
  blocked: { badge: "Blocked", tone: "short" },
  ready: { badge: "Ready", tone: "long" },
  running: { badge: "Running", tone: "long" },
  paused: { badge: "Paused", tone: "warn" },
  error: { badge: "Error", tone: "short" },
};

/** One short line under the state word. Never more than a line. */
const HINT: Record<Mode, string> = {
  blocked: "Clear the checks to start.",
  ready: "Press to start in paper mode.",
  running: "Taking simulated entries.",
  paused: "Holding. No new entries.",
  error: "The loop stopped on an error.",
};

/** A small round button flanking the dial. */
function Satellite({
  label,
  icon,
  tone,
  disabled,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  tone?: "danger";
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex w-14 flex-col items-center gap-1.5">
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "flex h-11 w-11 items-center justify-center rounded-full border transition active:scale-95",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          "disabled:cursor-not-allowed disabled:opacity-35 disabled:active:scale-100",
          tone === "danger"
            ? "border-short/30 bg-short-soft text-short hover:border-short/60"
            : "border-line bg-surface-2 text-muted hover:border-line-strong hover:text-fg",
        )}
      >
        {icon}
      </button>
      <span className="text-[10.5px] leading-tight text-subtle">{label}</span>
    </div>
  );
}

export function BotControls({
  readiness,
  onReviewError,
}: {
  readiness: Readiness;
  /** Opens whatever surface explains the current error. */
  onReviewError?: () => void;
}) {
  const botState = useDesk((s) => s.botState);
  const setBotState = useDesk((s) => s.setBotState);
  const closeAllPositions = useDesk((s) => s.closeAllPositions);
  const selectedAccountId = useDesk((s) => s.selectedAccountId);
  const account = useDesk((s) => s.accounts.find((a) => a.id === s.selectedAccountId));
  const openCount = useDesk(
    (s) => s.positions.filter((p) => p.accountId === s.selectedAccountId && p.status !== "Pending").length,
  );
  const confirmSkips = useDesk((s) => s.confirmSkips);
  const setConfirmSkip = useDesk((s) => s.setConfirmSkip);
  const restoreConfirms = useDesk((s) => s.restoreConfirms);
  const [pending, setPending] = useState<Action>(null);
  const [listOpen, setListOpen] = useState(false);
  const router = useRouter();

  const mode = modeFor(botState, readiness.ready);
  const copy = MODE_COPY[mode];
  const blocked = !readiness.ready && (mode === "blocked" || mode === "paused");
  /** The dial is "on" whenever the loop is live, paused included. */
  const powerOn = mode === "running" || mode === "paused";
  const canPower = mode === "ready" || powerOn;
  const hint = HINT[mode];
  const transition = (state: BotState, note: string) => setBotState(state, note);
  const label = account?.label ?? "the selected account";

  /**
   * What each action does, named once.
   *
   * The confirmations can now be switched off, which means every action has
   * two routes to it. If the dialog's handler held the behaviour, the
   * skipped path would be a second copy of it, and the two would drift.
   */
  const perform = (a: Exclude<Action, null>) => {
    if (a === "start") transition("Running", `Bot started in paper mode on ${label}.`);
    else if (a === "pause") transition("Paused", "New simulated entries paused by the operator.");
    else if (a === "resume") transition("Running", "Simulated entries resumed by the operator.");
    else if (a === "stop") transition("Stopped", "Bot stopped by the operator.");
    else if (a === "emergency") transition("Stopped", "Emergency stop triggered by the operator.");
    else if (a === "close-all") closeAllPositions(selectedAccountId);
  };

  /** Asks, unless the operator has said not to ask for this one. */
  const ask = (a: Exclude<Action, null>) => {
    if (confirmSkips[a]) perform(a);
    else setPending(a);
  };

  /** Confirm handler shared by every dialog: remember the choice, then act. */
  const confirm = (a: Exclude<Action, null>) => (dontAskAgain: boolean) => {
    if (dontAskAgain) setConfirmSkip(a, true);
    perform(a);
  };

  const silenced = ACTION_ORDER.filter((a) => confirmSkips[a]);

  // Shown in every mode where it can do something, and nowhere else.
  const closeAll =
    openCount > 0 ? (
      <Button variant="danger" onClick={() => setPending("close-all")}>
        Close all
      </Button>
    ) : null;

  return (
    <Card>
      <CardHeader
        title="Bot control"
        actions={
          <Badge tone={copy.tone} dot>
            {copy.badge}
          </Badge>
        }
      />
      <CardBody>
        {/*
          One dial, not a row of equal buttons.

          Starting and stopping the bot is the single most consequential thing
          on this desk, and it was sitting in a line of same-sized buttons
          where it read like "export csv". It is now the centre of the card:
          one large control that is green when the bot is off and red when it
          is running, so the state is legible from arm's length and the stop
          is a target you cannot miss in a hurry.

          Pause and emergency stop flank it as smaller satellites. They are
          real actions, so they stay reachable, but they are not the thing you
          are looking for when you open this screen.
        */}
        <div className="flex flex-col items-center py-1 text-center">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                mode === "running" && "animate-pulse bg-long",
                mode === "paused" && "bg-warn",
                (mode === "blocked" || mode === "error") && "bg-short",
                mode === "ready" && "bg-muted",
              )}
            />
            <span className="text-[12.5px] font-semibold tracking-tight">{copy.badge}</span>
          </div>

          <p className="mt-1 h-4 text-[11px] text-subtle">{hint}</p>

          <div className="mt-3 flex items-center justify-center gap-5">
            <Satellite
              label={mode === "paused" ? "Resume" : "Pause"}
              icon={
                mode === "paused" ? (
                  <PlayIcon className="h-4 w-4" />
                ) : (
                  <PauseIcon className="h-4 w-4" />
                )
              }
              disabled={mode === "paused" ? !readiness.ready : mode !== "running"}
              onClick={() => ask(mode === "paused" ? "resume" : "pause")}
            />

            <button
              type="button"
              disabled={!canPower}
              aria-label={powerOn ? "Stop the bot" : "Start the bot in paper mode"}
              onClick={() => ask(powerOn ? "stop" : "start")}
              className={cn(
                "flex h-[86px] w-[86px] items-center justify-center rounded-full text-white",
                "shadow-lg transition active:scale-95",
                "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent",
                "disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-subtle disabled:shadow-none disabled:active:scale-100",
                powerOn ? "bg-short-fill hover:brightness-115" : "bg-long-fill hover:brightness-115",
              )}
            >
              <PowerIcon className="h-9 w-9" strokeWidth={1.6} />
            </button>

            <Satellite
              label="Emergency stop"
              icon={<StopIcon className="h-4 w-4" />}
              tone="danger"
              disabled={mode !== "running" && mode !== "error" && mode !== "paused"}
              onClick={() => ask("emergency")}
            />
          </div>

          <p className="mt-2.5 text-[12.5px] font-semibold">
            {canPower ? (powerOn ? "Turn off" : "Turn on") : "Unavailable"}
          </p>
        </div>

        {/* A dead power button with no reason beside it is the silence this
            desk has already been fixed once for. */}
        {blocked ? (
          <div className="mt-3 flex items-center justify-center gap-2 border-t border-line pt-3">
            <span className="text-[11.5px] text-short">
              {readiness.actionsRequired} check{readiness.actionsRequired === 1 ? "" : "s"} to clear.
            </span>
            <Button size="sm" onClick={() => setListOpen(true)}>
              Why blocked?
            </Button>
          </div>
        ) : null}

        {/*
          A remembered "do not ask me again" with no way back is a one-way
          door: the operator who ticks it on Close all has no idea where the
          dialog went or how to get it back. It is named here, where it was
          switched off, and restored from the same place.
        */}
        {silenced.length ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line pt-3 text-[11px] text-subtle">
            <span>
              No confirmation for{" "}
              <span className="text-muted">
                {silenced.map((a) => ACTION_LABEL[a]).join(", ")}
              </span>
              .
            </span>
            <button
              type="button"
              onClick={restoreConfirms}
              className="font-medium text-accent hover:underline"
            >
              Ask me again
            </button>
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          {/* Required labelling. One line, but it stays. */}
          <p className="text-[11px] text-subtle">Paper trading only — no order reaches a broker.</p>
          <div className="flex gap-2">
            {openCount > 0 ? (
              <Button size="sm" variant="danger" onClick={() => ask("close-all")}>
                Close all
              </Button>
            ) : null}
            {!blocked ? (
              <Button size="sm" onClick={() => setListOpen(true)}>
                Checklist
              </Button>
            ) : null}
            {mode === "error" ? (
              <Button
                size="sm"
                onClick={() => (onReviewError ? onReviewError() : router.push("/journal"))}
              >
                Review error
              </Button>
            ) : null}
          </div>
        </div>
      </CardBody>

      <Modal
        open={listOpen}
        onClose={() => setListOpen(false)}
        title={readiness.ready ? "Readiness checklist" : "Blocked requirements"}
        description={
          readiness.ready
            ? "Everything that must hold before a simulated start."
            : `${readiness.actionsRequired} requirement${
                readiness.actionsRequired === 1 ? "" : "s"
              } still outstanding on ${account?.label ?? "this account"}.`
        }
        width="lg"
        footer={
          <Button variant="primary" onClick={() => setListOpen(false)}>
            Close
          </Button>
        }
      >
        <PreflightChecklist readiness={readiness} compact />
      </Modal>

      <ConfirmDialog
        open={pending === "start"}
        onClose={() => setPending(null)}
        onConfirm={confirm("start")}
        suppressible
        title="Start the bot in paper mode?"
        description="The simulation loop will begin generating signals and simulated orders for the selected account."
        confirmLabel="Start in paper mode"
        tone="primary"
        details="No live order is placed. Real execution is disabled in this release."
      />
      <ConfirmDialog
        open={pending === "pause"}
        onClose={() => setPending(null)}
        onConfirm={confirm("pause")}
        suppressible
        title="Pause new entries?"
        description="Open simulated positions keep running and keep their stops and targets. No new entries will be taken."
        confirmLabel="Pause entries"
        tone="warn"
      />
      <ConfirmDialog
        open={pending === "resume"}
        onClose={() => setPending(null)}
        onConfirm={confirm("resume")}
        suppressible
        title="Resume taking entries?"
        description="The bot will start accepting new signals again for the selected account."
        confirmLabel="Resume"
        tone="primary"
      />
      <ConfirmDialog
        open={pending === "stop"}
        onClose={() => setPending(null)}
        onConfirm={confirm("stop")}
        suppressible
        title="Stop the bot?"
        description="The simulation loop stops and no further entries are taken until you start it again."
        confirmLabel="Stop bot"
        tone="warn"
        details={`Open simulated positions on ${account?.label ?? "this account"} are left open.`}
      />
      <ConfirmDialog
        open={pending === "emergency"}
        onClose={() => setPending(null)}
        onConfirm={confirm("emergency")}
        suppressible
        title="Emergency stop"
        description="This halts the simulation immediately and blocks all new entries until you start the bot again."
        confirmLabel="Stop everything"
        details={`Open simulated positions on ${account?.label ?? "this account"} are left open. Use "Close all simulated positions" if you also want them flattened.`}
      />
      <ConfirmDialog
        open={pending === "close-all"}
        onClose={() => setPending(null)}
        onConfirm={confirm("close-all")}
        suppressible
        title="Close all simulated positions?"
        description={`${openCount} open simulated ticket(s) on ${account?.label ?? "this account"} will be closed at the current simulated price and moved to history.`}
        confirmLabel="Close all positions"
        details="This cannot be undone in the prototype, but it only affects local simulated data."
      />
    </Card>
  );
}
