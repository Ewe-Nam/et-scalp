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
import { InlineNote } from "@/components/ui/Misc";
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

const MODE_COPY: Record<Mode, { badge: string; tone: "short" | "warn" | "long" | "neutral"; line: string }> = {
  blocked: {
    badge: "Blocked",
    tone: "short",
    line: "Outstanding requirements are listed in the readiness checklist. Clear them to enable a simulated start.",
  },
  ready: {
    badge: "Ready",
    tone: "long",
    line: "Every readiness row passes. Starting runs the simulation only — no order is sent to a broker.",
  },
  running: {
    badge: "Running",
    tone: "long",
    line: "The simulation loop is generating signals and simulated orders for this account.",
  },
  paused: {
    badge: "Paused",
    tone: "warn",
    line: "Open simulated positions keep their stops and targets. No new entries are being taken.",
  },
  error: {
    badge: "Error",
    tone: "short",
    line: "The simulation loop stopped on an error. Review it before starting again.",
  },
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
  const transition = (state: BotState, note: string) => setBotState(state, note);

  // Shown in every mode where it can do something, and nowhere else.
  const closeAll =
    openCount > 0 ? (
      <Button variant="danger" onClick={() => setPending("close-all")}>
        Close all simulated positions
      </Button>
    ) : null;

  return (
    <Card>
      <CardHeader
        title="Bot control"
        subtitle="Every action below affects the simulation only. No order is sent to a broker."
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
              <Button variant="primary" onClick={() => router.push("/accounts")}>
                Complete compliance review
              </Button>
              <Button onClick={() => setListOpen(true)}>View blocked requirements</Button>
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
                Start simulated bot
              </Button>
              <Button onClick={() => setListOpen(true)}>View checklist</Button>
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
                Pause new entries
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
                Resume bot
              </Button>
              <Button icon={<StopIcon className="h-4 w-4" />} onClick={() => setPending("stop")}>
                Stop bot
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

        <p className="text-[11.5px] leading-snug text-muted">{copy.line}</p>

        {mode === "paused" && !readiness.ready ? (
          <InlineNote tone="short">
            <strong className="font-semibold">Resume is unavailable.</strong>{" "}
            {readiness.actionsRequired} readiness row
            {readiness.actionsRequired === 1 ? "" : "s"} still need attention on{" "}
            {account?.label ?? "this account"}.
          </InlineNote>
        ) : null}

        <InlineNote tone="paper">
          Paper trading only — no order on this desk reaches a broker.
          {mode === "running" || mode === "error" ? (
            <>
              {" "}
              Emergency stop halts the simulation loop and leaves simulated positions untouched
              until you close them. In a later phase it would also send a flatten instruction to
              the broker agent — that path does not exist in this build.
            </>
          ) : null}
        </InlineNote>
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
