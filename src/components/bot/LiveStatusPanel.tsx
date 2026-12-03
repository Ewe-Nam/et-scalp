"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import type { DeskAlert } from "@/lib/types";
import type { Readiness } from "@/lib/risk/readiness";
import type { ComplianceEvaluation } from "@/lib/types";
import { useDesk } from "@/lib/store/useDesk";
import { clockTime, money, pct, timeAgo } from "@/lib/format";
import { Card } from "@/components/ui/Card";
import { Badge, PaperBadge } from "@/components/ui/Badge";
import { FeedBadge } from "@/components/shell/FeedBadge";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { InlineNote } from "@/components/ui/Misc";
import { STATE_STYLE } from "@/components/shell/BotStatePill";
import { PreflightChecklist } from "@/components/bot/PreflightChecklist";
import { AlertIcon, CheckIcon } from "@/components/shell/Icons";

export interface LiveStatusProps {
  accountLabel: string;
  accountStatus: string;
  symbol: string;
  strategyName: string | null;
  lastHeartbeat: number;
  now: number;
  readiness: Readiness;
  alerts: DeskAlert[];
  compliance: ComplianceEvaluation;
  openPositions: number;
  openExposurePct: number;
  exposureCapPct: number;
  dailyLossRemaining: number;
  currency: string;
}

/**
 * The single live-status surface.
 *
 * Status that appears here is deliberately NOT repeated in the page chrome: the
 * top banner carries the paper-trading warning, this panel carries the mode
 * badge, the bot state, the active context and one attention indicator.
 */
export function LiveStatusPanel(props: LiveStatusProps) {
  const {
    accountLabel,
    accountStatus,
    symbol,
    strategyName,
    lastHeartbeat,
    now,
    readiness,
    alerts,
    compliance,
    openPositions,
    openExposurePct,
    exposureCapPct,
    dailyLossRemaining,
    currency,
  } = props;

  const botState = useDesk((s) => s.botState);
  const [open, setOpen] = useState(false);

  const style = STATE_STYLE[botState];
  const liveAlerts = alerts.filter((a) => !a.acknowledged);
  const blocking = compliance.blocks;
  const botError = botState === "Error";
  const hasError =
    liveAlerts.some((a) => a.severity === "error") || blocking.length > 0 || botError;
  // "Ready" is shown only when EVERY readiness row passes — operational checks,
  // compliance requirements and the per-account opt-in alike — and the bot is
  // not sitting in an error state.
  const attention = !readiness.ready || liveAlerts.length > 0 || botError;

  /** The panel stays compact while the desk is idle and nothing needs a decision. */
  const expanded = attention || botState === "Running" || openPositions > 0;

  const ageSeconds = Math.max(0, Math.round((now - lastHeartbeat) / 1000));

  const summary = [
    botError ? "Bot error" : null,
    readiness.ready ? null : `${readiness.passed}/${readiness.total} passed`,
    readiness.actionsRequired
      ? `${readiness.actionsRequired} action${readiness.actionsRequired === 1 ? "" : "s"} required`
      : null,
    liveAlerts.length ? `${liveAlerts.length} alert${liveAlerts.length === 1 ? "" : "s"}` : null,
  ].filter(Boolean);

  return (
    <>
      <Card className={cn("overflow-hidden", style.ring)}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 sm:px-5">
          {/* 1 — mode, and what the prices on this panel actually are */}
          <PaperBadge compact />
          <FeedBadge compact />

          {/* 2 — bot state and last update */}
          <span className="flex items-center gap-2">
            <span className={cn("flex items-center gap-1.5 text-[12px] font-semibold", style.text)}>
              <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} aria-hidden />
              {style.label}
            </span>
            <span
              className="text-[11px] text-subtle"
              title="Time since the desk last refreshed its prices"
            >
              {clockTime(new Date(lastHeartbeat).toISOString())}, {ageSeconds}s ago
            </span>
          </span>

          {/* 3 — active context, plain text (the selector lives in the header and drawer) */}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px]">
            <span className="truncate font-medium text-fg">{accountLabel}</span>
            <span aria-hidden className="h-3 w-px shrink-0 bg-line-strong" />
            <span className="font-medium text-fg">{symbol}</span>
            {strategyName ? (
              <>
                <span aria-hidden className="h-3 w-px shrink-0 bg-line-strong" />
                <span className="truncate text-muted">{strategyName}</span>
              </>
            ) : null}
            {accountStatus !== "Connected" ? (
              <Badge tone={accountStatus === "Delayed" ? "warn" : "short"} dot>
                {accountStatus}
              </Badge>
            ) : null}
          </span>

          {/* 4 — one attention / ready indicator */}
          <button
            type="button"
            onClick={() => setOpen(true)}
            title={
              attention
                ? "Open the readiness checklist and alerts"
                : "Every readiness row passes — open the checklist"
            }
            className={cn(
              "ml-auto inline-flex min-h-[2rem] items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition",
              attention
                ? hasError
                  ? "border-short/35 bg-short-soft text-short hover:border-short/60"
                  : "border-warn/35 bg-warn-soft text-warn hover:border-warn/60"
                : "border-long/35 bg-long-soft text-long hover:border-long/60",
            )}
          >
            {attention ? (
              <AlertIcon className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckIcon className="h-3 w-3 shrink-0" />
            )}
            {attention ? (
              <span className="flex flex-wrap items-center gap-x-1.5">
                <span>Attention required</span>
                {summary.map((s) => (
                  <span key={s} className="font-medium opacity-80">
                   , {s}
                  </span>
                ))}
              </span>
            ) : (
              <span>Ready</span>
            )}
          </button>
        </div>

        {/* Expanded detail — only while something is actually happening */}
        {expanded ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-line bg-surface-2 px-4 py-2 text-[11px] sm:px-5">
            <Detail label="Open positions" value={`${openPositions}`} />
            <Detail
              label="Open exposure"
              value={`${pct(openExposurePct)} of ${pct(exposureCapPct, 0)} cap`}
              tone={openExposurePct > exposureCapPct ? "short" : undefined}
            />
            <Detail
              label="Daily loss remaining"
              value={money(dailyLossRemaining, currency, 0)}
              tone={dailyLossRemaining <= 0 ? "short" : undefined}
            />
            {blocking.length ? (
              <span className="text-[11px] text-short">
                Simulated start blocked — {blocking[0].rule.name}
              </span>
            ) : null}
          </div>
        ) : null}
      </Card>

      <AttentionModal
        open={open}
        onClose={() => setOpen(false)}
        readiness={readiness}
        alerts={liveAlerts}
        compliance={compliance}
        now={now}
        accountLabel={accountLabel}
      />
    </>
  );
}

function Detail({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "short";
}) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-subtle">{label}</span>
      <span className={cn("tabular font-medium", tone === "short" ? "text-short" : "text-fg")}>
        {value}
      </span>
    </span>
  );
}

function AttentionModal({
  open,
  onClose,
  readiness,
  alerts,
  compliance,
  now,
  accountLabel,
}: {
  open: boolean;
  onClose: () => void;
  readiness: Readiness;
  alerts: DeskAlert[];
  compliance: ComplianceEvaluation;
  now: number;
  accountLabel: string;
}) {
  const acknowledgeAlert = useDesk((s) => s.acknowledgeAlert);
  const clear = readiness.ready && alerts.length === 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="lg"
      title={clear ? "Ready to start" : "Attention required"}
      description={
        clear
          ? `Every readiness row passes and there are no open alerts for ${accountLabel}. Simulated activity only.`
          : `${readiness.summary} on ${accountLabel}.`
      }
      footer={
        <Button variant="primary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        {compliance.blocks.length ? (
          <div className="space-y-2">
            {compliance.blocks.map((b) => (
              <InlineNote key={b.rule.id} tone="short">
                <strong className="font-semibold">{b.rule.name}.</strong> {b.detail}
                {b.remedy ? ` ${b.remedy}` : ""}
                {b.evidence ? (
                  <span className="mt-1 block opacity-80">Observed: {b.evidence}</span>
                ) : null}
              </InlineNote>
            ))}
          </div>
        ) : null}

        {alerts.length ? (
          <div className="space-y-2">
            {alerts.map((a) => (
              <div
                key={a.id}
                className={cn(
                  "flex flex-wrap items-start gap-2 rounded-lg border px-3 py-2",
                  a.severity === "error" ? "border-short/30 bg-short-soft" : "border-warn/30 bg-warn-soft",
                )}
              >
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "text-[12px] font-semibold",
                      a.severity === "error" ? "text-short" : "text-warn",
                    )}
                  >
                    {a.title}
                    <span className="ml-1.5 font-normal text-subtle">{timeAgo(a.timestamp, now)}</span>
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-muted">{a.message}</p>
                </div>
                {a.id.startsWith("derived-") ? null : (
                  <Button size="sm" onClick={() => acknowledgeAlert(a.id)}>
                    Acknowledge
                  </Button>
                )}
              </div>
            ))}
          </div>
        ) : null}

        <PreflightChecklist readiness={readiness} compact />
      </div>
    </Modal>
  );
}
