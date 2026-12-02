"use client";

import { useState } from "react";
import type { BrokerAccount, ComplianceEvaluation, ProviderPolicy } from "@/lib/types";
import { STATUS_TONE } from "@/lib/compliance/engine";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge, SimulatedTag } from "@/components/ui/Badge";
import { InlineNote, KeyValueGrid } from "@/components/ui/Misc";
import { ComplianceDetailsModal } from "@/components/compliance/ComplianceDetails";
import type { ActivityStats } from "@/lib/compliance/activity";

const addon = (v: "yes" | "no" | "unknown" | undefined) =>
  v === "yes" ? "Enabled" : v === "no" ? "Not enabled" : "Unknown";

/**
 * Live Overview compliance card. Every claim is qualified: the status reflects
 * the operator's own settings, never a provider's decision.
 */
export function ComplianceStatusCard({
  account,
  evaluation,
  providers,
  activity,
}: {
  account: BrokerAccount;
  evaluation: ComplianceEvaluation;
  providers: ProviderPolicy[];
  /** Observed simulated activity the behaviour rules were measured against. */
  activity?: ActivityStats;
}) {
  const [open, setOpen] = useState(false);
  const profile = account.compliance;
  const provider = providers.find((p) => p.id === account.providerId);
  const pol = provider?.platforms[account.platform];
  const isProp = account.kind === "prop-firm";

  return (
    <>
      <Card>
        <CardHeader
          title="Compliance status"
          subtitle="Simulated only — based on the rules and profile you maintain for this account."
          actions={
            <div className="flex items-center gap-2">
              <Badge tone={STATUS_TONE[evaluation.status]} dot>
                {evaluation.status}
              </Badge>
              <Button size="sm" onClick={() => setOpen(true)}>
                View compliance details
              </Button>
            </div>
          }
        />
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <SimulatedTag />
            <Badge tone="long">{evaluation.passed.length} passed</Badge>
            <Badge tone="warn">{evaluation.warnings.length} warnings</Badge>
            <Badge tone="short">{evaluation.blocks.length} blocking</Badge>
          </div>

          <p className="text-[11.5px] leading-snug text-muted">{evaluation.statusDetail}</p>

          <KeyValueGrid
            rows={[
              ["Account", account.label],
              ["Account type", isProp ? provider?.name ?? "Prop firm" : "Standard broker"],
              ["Platform", account.platform],
              ...(isProp
                ? ([
                    ["Phase", profile?.phase || "Not recorded"],
                    [
                      "Platform policy",
                      pol
                        ? pol.automation === "manual-only"
                          ? "Manual only"
                          : "Potentially automation-capable"
                        : "Not recorded",
                    ],
                    ["EA add-on", addon(profile?.eaAddon)],
                    ["VPS add-on", addon(profile?.vpsAddon)],
                    [
                      "Last rule verification",
                      evaluation.lastVerified ? evaluation.lastVerified.slice(0, 10) : "Never",
                    ],
                  ] as Array<[string, string]>)
                : []),
              ["Simulated bot controls", account.automationEnabled ? "Enabled" : "Not enabled"],
            ]}
          />

          {activity ? (
            <div className="rounded-lg border border-line bg-surface-2 px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-subtle">
                Observed simulated activity
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-subtle">
                What the behaviour rules above were measured against, not only the configured
                limits.
              </p>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11.5px] sm:grid-cols-4">
                <dt className="text-subtle">Entries, last hour</dt>
                <dd className="tabular text-right text-fg sm:text-left">{activity.tradesLastHour}</dd>
                <dt className="text-subtle">Orders, last minute</dt>
                <dd className="tabular text-right text-fg sm:text-left">
                  {activity.ordersLastMinute}
                </dd>
                <dt className="text-subtle">Shortest hold</dt>
                <dd className="tabular text-right text-fg sm:text-left">
                  {activity.shortestHoldSeconds === null
                    ? "—"
                    : `${Math.round(activity.shortestHoldSeconds)}s`}
                </dd>
                <dt className="text-subtle">Open exposure</dt>
                <dd className="tabular text-right text-fg sm:text-left">
                  {activity.exposurePct.toFixed(1)}%
                </dd>
              </dl>
              <p className="mt-1.5 text-[10.5px] text-subtle">
                Holding times sampled from {activity.holdSeconds.length} simulated trade
                {activity.holdSeconds.length === 1 ? "" : "s"} closed in the last{" "}
                {activity.lookbackHours}h.
              </p>
            </div>
          ) : null}

          {evaluation.blocks.length ? (
            // Compact summary rather than a wall of red text — the explanation
            // lives in the drawer and in the readiness checklist rows.
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="flex w-full items-center justify-between gap-3 rounded-lg border border-short/35 bg-short-soft px-3 py-2.5 text-left transition hover:brightness-105"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Badge tone="short" dot>
                  Blocked
                </Badge>
                <span className="truncate text-[12px] font-medium text-short">
                  {evaluation.blocks.length} compliance requirement
                  {evaluation.blocks.length === 1 ? "" : "s"} missing
                </span>
              </span>
              <span className="shrink-0 text-[11px] font-medium text-short">View all →</span>
            </button>
          ) : (
            <InlineNote tone="paper">
              No blocking rule currently fails against your settings. That is not a statement that
              your provider permits automation — verify their current rules yourself.
            </InlineNote>
          )}
        </CardBody>
      </Card>

      <ComplianceDetailsModal
        open={open}
        onClose={() => setOpen(false)}
        account={account}
        evaluation={evaluation}
        providers={providers}
      />
    </>
  );
}
