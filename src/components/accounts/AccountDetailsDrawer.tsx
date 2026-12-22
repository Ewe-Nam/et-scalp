"use client";

import { useState } from "react";
import type { BrokerAccount } from "@/lib/types";
import { useDesk } from "@/lib/store/useDesk";
import { useCompliance, useEffectiveRules } from "@/lib/store/selectors";
import { maskAccountId, money, timeAgo } from "@/lib/format";
import { Modal, ConfirmDialog } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Badge, SimulatedTag } from "@/components/ui/Badge";
import { SectionLabel } from "@/components/ui/Card";
import { InlineNote, KeyValueGrid } from "@/components/ui/Misc";
import { Toggle } from "@/components/ui/Field";
import { FrozenTag } from "@/components/ui/FrozenTag";
import { AccountBadges } from "@/components/compliance/AccountBadges";
import { ComplianceRuleList, ComplianceSummary } from "@/components/compliance/ComplianceDetails";

type Tab = "settings" | "risk" | "compliance" | "activity";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "settings", label: "Settings" },
  { id: "risk", label: "Risk limits" },
  { id: "compliance", label: "Compliance" },
  { id: "activity", label: "Activity" },
];

export function AccountDetailsDrawer({
  open,
  account,
  now,
  onClose,
  onEdit,
}: {
  open: boolean;
  account: BrokerAccount | null;
  now: number;
  onClose: () => void;
  onEdit: () => void;
}) {
  const [tab, setTab] = useState<Tab>("settings");
  const [revealed, setRevealed] = useState(false);
  const [automationConfirm, setAutomationConfirm] = useState(false);

  const providers = useDesk((s) => s.providers);
  const journal = useDesk((s) => s.journal);
  const setAutomationEnabled = useDesk((s) => s.setAutomationEnabled);
  const logEvent = useDesk((s) => s.logEvent);

  const evaluation = useCompliance(now, account?.id);
  const { rules } = useEffectiveRules(account ? { accountId: account.id } : undefined);

  if (!account) return null;

  const events = journal.filter((e) => e.accountId === account.id).slice(0, 12);
  const canEnableAutomation = evaluation.startPermitted;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="lg"
      title={account.label}
      description={`${account.broker}, ${account.platform}, ${account.server} — simulated account`}
      footer={
        <>
          <Button onClick={onEdit}>Edit account</Button>
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <AccountBadges account={account} providers={providers} />
          <SimulatedTag />
        </div>

        <div role="tablist" className="flex flex-wrap gap-1 rounded-lg border border-line bg-surface-2 p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={
                tab === t.id
                  ? "rounded-md bg-surface px-2.5 py-1.5 text-[12px] font-medium text-fg shadow-[var(--shadow-card)]"
                  : "rounded-md px-2.5 py-1.5 text-[12px] font-medium text-muted transition hover:text-fg"
              }
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "settings" ? (
          <div className="space-y-3">
            <KeyValueGrid
              rows={[
                ["Account number", revealed ? account.accountId : maskAccountId(account.accountId)],
                ["Mode", account.mode],
                ["Connection", account.status],
                ["Currency", account.currency],
                ["Balance", money(account.balance, account.currency)],
                [
                  "Equity",
                  <>
                    {money(account.equity, account.currency)}
                    <FrozenTag accountId={account.id} />
                  </>,
                ],
                ["Free margin", money(account.freeMargin, account.currency)],
                ["Leverage", `1:${account.leverage}`],
                ["Last update", timeAgo(account.lastUpdate, now)],
                [
                  "Symbol mapping",
                  account.symbolMap.map((m) => `${m.canonical}→${m.brokerSymbol}`).join(", ") || "—",
                ],
              ]}
            />
            <Button size="sm" onClick={() => setRevealed((v) => !v)}>
              {revealed ? "Mask account number" : "Reveal account number"}
            </Button>
            {account.notes ? (
              <p className="text-[11.5px] leading-snug text-muted">{account.notes}</p>
            ) : null}
          </div>
        ) : null}

        {tab === "risk" ? (
          <div className="space-y-3">
            <SectionLabel>Effective limits for this account</SectionLabel>
            <KeyValueGrid
              rows={[
                ["Risk per trade", `${rules.riskPerTrade}${rules.sizingMode === "percent-risk" ? "%" : ` ${account.currency}`}`],
                ["Stop loss", `${rules.stopLossPips} pips`],
                ["Max open positions", rules.maxOpenPositions],
                ["Max account exposure", `${rules.maxAccountExposurePct}%`],
                ["Daily loss limit", money(rules.dailyLossLimit, account.currency, 0)],
                ["Max drawdown", `${rules.maxDrawdownPct}%`],
                ["Minimum holding time", `${rules.minHoldingSeconds}s`],
                ["Trade frequency cap", `${rules.maxTradesPerHour}/hour`],
                ["Order frequency cap", `${rules.maxOrdersPerMinute}/minute`],
                ["Concurrent exposure cap", `${rules.maxConcurrentExposurePct}%`],
              ]}
            />
            <p className="text-[11px] text-subtle">
              Edit these in Position Control, where you can also see which scope supplies each value.
            </p>
          </div>
        ) : null}

        {tab === "compliance" ? (
          <div className="space-y-4">
            {account.kind === "prop-firm" ? (
              <InlineNote tone="warn">
                These results come from the rules and the profile you maintain yourself. This
                application does not provide compliance advice — confirm current rules with your
                provider.
              </InlineNote>
            ) : (
              <InlineNote tone="paper">Standard broker account.</InlineNote>
            )}

            <ComplianceSummary account={account} evaluation={evaluation} providers={providers} />

            <Toggle
              checked={account.automationEnabled}
              disabled={!canEnableAutomation && !account.automationEnabled}
              onCheckedChange={(v) => {
                if (v) setAutomationConfirm(true);
                else {
                  setAutomationEnabled(account.id, false);
                  logEvent(
                    "compliance.profile-updated",
                    "warning",
                    `Simulated bot controls were disabled for ${account.label}.`,
                    { automationEnabled: false, simulated: true },
                    account.id,
                    null,
                    {
                      providerId: account.providerId,
                      phase: account.compliance?.phase ?? null,
                      status: evaluation.status,
                    },
                  );
                }
              }}
              label="Simulated bot controls enabled for this account"
              description={
                canEnableAutomation
                  ? "Allows the simulated start / resume controls for this account. Nothing reaches a broker."
                  : "Unavailable while a blocking rule fails for this account."
              }
            />

            <div>
              <SectionLabel>Rules evaluated</SectionLabel>
              <ComplianceRuleList evaluation={evaluation} />
            </div>
          </div>
        ) : null}

        {tab === "activity" ? (
          <div className="space-y-2">
            {events.length === 0 ? (
              <p className="text-[11.5px] text-subtle">No journal events for this account yet.</p>
            ) : (
              events.map((e) => (
                <div key={e.id} className="rounded-lg border border-line bg-surface-2 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      tone={
                        e.severity === "error"
                          ? "short"
                          : e.severity === "warning"
                            ? "warn"
                            : e.severity === "success"
                              ? "long"
                              : "neutral"
                      }
                    >
                      {e.type}
                    </Badge>
                    <span className="text-[10.5px] text-subtle">{timeAgo(e.timestamp, now)}</span>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-snug text-muted">{e.message}</p>
                </div>
              ))
            )}
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={automationConfirm}
        onClose={() => setAutomationConfirm(false)}
        onConfirm={() => {
          setAutomationConfirm(false);
          setAutomationEnabled(account.id, true);
          logEvent(
            "compliance.profile-updated",
            "info",
            `Simulated bot controls were enabled for ${account.label}.`,
            { automationEnabled: true, simulated: true },
            account.id,
            null,
            {
              providerId: account.providerId,
              phase: account.compliance?.phase ?? null,
              status: evaluation.status,
            },
          );
        }}
        tone="warn"
        title="Enable simulated bot controls for this account?"
        confirmLabel="Enable simulated controls"
        description={`This unlocks the simulated start, pause and resume controls for ${account.label}.`}
        details={
          <p>
            Based on the settings you maintain, no blocking rule currently fails for this account.
            That is not a statement that automation is permitted by your provider — verify their
            current rules yourself. Real order execution stays disabled in this release.
          </p>
        }
      />
    </Modal>
  );
}
