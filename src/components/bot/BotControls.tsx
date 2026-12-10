"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useDesk } from "@/lib/store/useDesk";
import type { BotState } from "@/lib/types";
import type { Readiness } from "@/lib/risk/readiness";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { PreflightChecklist } from "@/components/bot/PreflightChecklist";
import { PauseIcon, PlayIcon, StopIcon } from "@/components/shell/Icons";

type Action = "start" | "pause" | "resume" | "stop" | "emergency" | "close-all" | null;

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
  const [pending, setPending] = useState<Action>(null);
  const [listOpen, setListOpen] = useState(false);
  const router = useRouter();

  const mode = modeFor(botState, readiness.ready);
  const copy = MODE_COPY[mode];
  const blocked = !readiness.ready && (mode === "blocked" || mode === "paused");
  const transition = (state: BotState, note: string) => setBotState(state, note);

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
      <CardBody className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {mode === "blocked" ? (
            <>
              {/* Disabled rather than replaced by a shortcut to one fix. What
                  blocks a start is not always compliance, so the button that
                  opens the checklist is the honest route. */}
              <Button variant="primary" icon={<PlayIcon className="h-4 w-4" />} disabled>
                Start
              </Button>
              <Button onClick={() => setListOpen(true)}>Why blocked?</Button>
              {closeAll}
            </>
          ) : null}

          {mode === "ready" ? (
            <>
              <Button
                variant="primary"
                icon={<PlayIcon className="h-4 w-4" />}
                onClick={() => setPending("start")}
              >
                Start
              </Button>
              <Button onClick={() => setListOpen(true)}>Checklist</Button>
              {closeAll}
            </>
          ) : null}

          {mode === "running" ? (
            <>
              <Button
                variant="warn"
                icon={<PauseIcon className="h-4 w-4" />}
                onClick={() => setPending("pause")}
              >
                Pause
              </Button>
              <Button
                variant="danger"
                icon={<StopIcon className="h-4 w-4" />}
                onClick={() => setPending("emergency")}
              >
                Emergency stop
              </Button>
              {closeAll}
            </>
          ) : null}

          {mode === "paused" ? (
            <>
              <Button
                variant="primary"
                icon={<PlayIcon className="h-4 w-4" />}
                disabled={!readiness.ready}
                title={readiness.ready ? undefined : "Resolve the outstanding readiness rows first."}
                onClick={() => setPending("resume")}
              >
                Resume
              </Button>
              <Button icon={<StopIcon className="h-4 w-4" />} onClick={() => setPending("stop")}>
                Stop
              </Button>
              {closeAll}
            </>
          ) : null}

          {mode === "error" ? (
            <>
              {/* The error itself is recorded in the journal, so that is where
                  "review" sends the operator unless a handler says otherwise. */}
              <Button
                variant="primary"
                onClick={() => (onReviewError ? onReviewError() : router.push("/journal"))}
              >
                Review error
              </Button>
              <Button
                variant="danger"
                icon={<StopIcon className="h-4 w-4" />}
                onClick={() => setPending("emergency")}
              >
                Emergency stop
              </Button>
              {closeAll}
            </>
          ) : null}
        </div>

        {/* A greyed-out button with no reason beside it is the silence this
            desk has already been fixed once for. One line, and the checklist
            a click away, is the least that can replace the panel. */}
        {blocked ? (
          <p className="text-[11.5px] leading-snug text-short">
            {readiness.actionsRequired} check{readiness.actionsRequired === 1 ? "" : "s"} to clear.
          </p>
        ) : null}

        {/* Required labelling. It is one line, not a paragraph, but it stays. */}
        <p className="text-[11px] leading-snug text-subtle">Paper trading only — no order reaches a broker.</p>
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
        onConfirm={() =>
          transition("Running", `Bot started in paper mode on ${account?.label ?? "the selected account"}.`)
        }
        title="Start the bot in paper mode?"
        description="The simulation loop will begin generating signals and simulated orders for the selected account."
        confirmLabel="Start in paper mode"
        tone="primary"
        details="No live order is placed. Real execution is disabled in this release."
      />
      <ConfirmDialog
        open={pending === "pause"}
        onClose={() => setPending(null)}
        onConfirm={() => transition("Paused", "New simulated entries paused by the operator.")}
        title="Pause new entries?"
        description="Open simulated positions keep running and keep their stops and targets. No new entries will be taken."
        confirmLabel="Pause entries"
        tone="warn"
      />
      <ConfirmDialog
        open={pending === "resume"}
        onClose={() => setPending(null)}
        onConfirm={() => transition("Running", "Simulated entries resumed by the operator.")}
        title="Resume taking entries?"
        description="The bot will start accepting new signals again for the selected account."
        confirmLabel="Resume"
        tone="primary"
      />
      <ConfirmDialog
        open={pending === "stop"}
        onClose={() => setPending(null)}
        onConfirm={() => transition("Stopped", "Bot stopped by the operator.")}
        title="Stop the bot?"
        description="The simulation loop stops and no further entries are taken until you start it again."
        confirmLabel="Stop bot"
        tone="warn"
        details={`Open simulated positions on ${account?.label ?? "this account"} are left open.`}
      />
      <ConfirmDialog
        open={pending === "emergency"}
        onClose={() => setPending(null)}
        onConfirm={() => transition("Stopped", "Emergency stop triggered by the operator.")}
        title="Emergency stop"
        description="This halts the simulation immediately and blocks all new entries until you start the bot again."
        confirmLabel="Stop everything"
        details={`Open simulated positions on ${account?.label ?? "this account"} are left open. Use "Close all simulated positions" if you also want them flattened.`}
      />
      <ConfirmDialog
        open={pending === "close-all"}
        onClose={() => setPending(null)}
        onConfirm={() => closeAllPositions(selectedAccountId)}
        title="Close all simulated positions?"
        description={`${openCount} open simulated ticket(s) on ${account?.label ?? "this account"} will be closed at the current simulated price and moved to history.`}
        confirmLabel="Close all positions"
        details="This cannot be undone in the prototype, but it only affects local simulated data."
      />
    </Card>
  );
}
