"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import type {
  BrokerAccount,
  ComplianceEvaluation,
  ComplianceRule,
  ProviderPolicy,
  RuleOutcome,
} from "@/lib/types";
import { SCOPE_LABEL } from "@/lib/compliance/rules";
import { STATUS_TONE } from "@/lib/compliance/engine";
import { useDesk } from "@/lib/store/useDesk";
import { Badge, SimulatedTag } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/Card";
import { InlineNote, KeyValueGrid } from "@/components/ui/Misc";
import { NumberField, TextField, Toggle } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";

const OUTCOME: Record<RuleOutcome, { label: string; tone: "long" | "warn" | "short" | "neutral" | "info" }> = {
  pass: { label: "Passed", tone: "long" },
  warn: { label: "Warning", tone: "warn" },
  block: { label: "Blocking", tone: "short" },
  unknown: { label: "Unknown", tone: "info" },
  "not-applicable": { label: "Not evaluated", tone: "neutral" },
};

const dateOnly = (iso: string | null) => (iso ? iso.slice(0, 10) : "Never");

/** Status headline plus the counts, reused by the card and the drawer. */
export function ComplianceSummary({
  account,
  evaluation,
  providers,
}: {
  account: BrokerAccount;
  evaluation: ComplianceEvaluation;
  providers: ProviderPolicy[];
}) {
  const profile = account.compliance;
  const provider = providers.find((p) => p.id === account.providerId);
  const pol = provider?.platforms[account.platform];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[evaluation.status]} dot>
          {evaluation.status}
        </Badge>
        <SimulatedTag />
      </div>
      <p className="text-[11.5px] leading-snug text-muted">{evaluation.statusDetail}</p>

      <KeyValueGrid
        rows={[
          ["Account type", account.kind === "prop-firm" ? "Prop firm" : "Broker"],
          ["Provider", provider?.name ?? "—"],
          ["Phase", profile?.phase || "Not recorded"],
          ["Platform", account.platform],
          [
            "Platform policy",
            pol
              ? pol.automation === "manual-only"
                ? "Manual only"
                : "Potentially automation-capable"
              : "Not recorded",
          ],
          ["EA add-on", profile ? labelAddon(profile.eaAddon) : "—"],
          ["VPS add-on", profile ? labelAddon(profile.vpsAddon) : "—"],
          ["Last verified", dateOnly(evaluation.lastVerified)],
        ]}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="long">{evaluation.passed.length} passed</Badge>
        <Badge tone="warn">{evaluation.warnings.length} warnings</Badge>
        <Badge tone="short">{evaluation.blocks.length} blocking</Badge>
        {evaluation.unknowns.length ? (
          <Badge tone="info">{evaluation.unknowns.length} unknown</Badge>
        ) : null}
      </div>
    </div>
  );
}

function labelAddon(v: "yes" | "no" | "unknown"): string {
  return v === "yes" ? "Recorded as enabled" : v === "no" ? "Recorded as not enabled" : "Unknown";
}

/** The full, editable rule list for one account. */
export function ComplianceRuleList({
  evaluation,
  editable = true,
}: {
  evaluation: ComplianceEvaluation;
  editable?: boolean;
}) {
  const toggleRule = useDesk((s) => s.toggleRule);
  const setRuleValue = useDesk((s) => s.setRuleValue);
  const [open, setOpen] = useState<string | null>(null);

  const order: RuleOutcome[] = ["block", "warn", "unknown", "pass", "not-applicable"];
  const sorted = [...evaluation.results].sort(
    (a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome),
  );

  return (
    <div className="space-y-2">
      {sorted.map(({ rule, outcome, detail, remedy, evidence }) => {
        const meta = OUTCOME[outcome];
        const expanded = open === rule.id;
        return (
          <div
            key={rule.id}
            className={cn(
              "rounded-lg border bg-surface-2 transition",
              outcome === "block"
                ? "border-short/30"
                : outcome === "warn"
                  ? "border-warn/30"
                  : "border-line",
            )}
          >
            <button
              type="button"
              onClick={() => setOpen(expanded ? null : rule.id)}
              aria-expanded={expanded}
              className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left"
            >
              <Badge tone={meta.tone} className="mt-0.5 shrink-0">
                {meta.label}
              </Badge>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[12.5px] font-medium text-fg">{rule.name}</span>
                  <Badge tone="neutral">{SCOPE_LABEL[rule.scope.kind]}</Badge>
                  {rule.locked ? <Badge tone="paper">Locked</Badge> : null}
                  {!rule.enabled && !rule.locked ? <Badge tone="neutral">Off</Badge> : null}
                </span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-muted">{detail}</span>
                {evidence ? (
                  <span className="mt-1 block text-[11px] leading-snug text-subtle">
                    <span className="font-medium uppercase tracking-[0.1em]">Observed</span>{" "}
                    {evidence}
                  </span>
                ) : null}
              </span>
              <svg
                viewBox="0 0 12 12"
                aria-hidden
                className={cn("mt-1 h-3 w-3 shrink-0 text-subtle transition", expanded && "rotate-180")}
              >
                <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            </button>

            {expanded ? (
              <div className="space-y-3 border-t border-line px-3 py-3">
                <p className="text-[11.5px] leading-snug text-muted">{rule.description}</p>
                {remedy ? <InlineNote tone="warn">{remedy}</InlineNote> : null}

                {rule.locked ? (
                  <InlineNote tone="paper">
                    This restriction is part of the build and cannot be edited or turned off.
                  </InlineNote>
                ) : editable ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {rule.valueKind === "number" ? (
                      <NumberField
                        label="Threshold"
                        value={typeof rule.value === "number" ? rule.value : 0}
                        onValueChange={(value) => setRuleValue(rule.id, { value })}
                        min={0}
                        suffix={rule.unit}
                      />
                    ) : null}
                    <TextField
                      label="Source / reference"
                      value={rule.source}
                      onValueChange={(source) => setRuleValue(rule.id, { source })}
                      placeholder="Where you verified this rule"
                    />
                    <TextField
                      label="Last verified"
                      type="date"
                      value={rule.lastVerified ? rule.lastVerified.slice(0, 10) : ""}
                      onValueChange={(v) =>
                        setRuleValue(rule.id, {
                          lastVerified: v ? new Date(`${v}T00:00:00.000Z`).toISOString() : null,
                        })
                      }
                    />
                    <Toggle
                      checked={rule.enabled}
                      onCheckedChange={(enabled) => toggleRule(rule.id, enabled)}
                      label="Rule enabled"
                      description="Turning a rule off stops it being evaluated. Your own records are the only source for it."
                    />
                  </div>
                ) : (
                  <RuleReadout rule={rule} />
                )}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function RuleReadout({ rule }: { rule: ComplianceRule }) {
  return (
    <KeyValueGrid
      rows={[
        ["Severity", rule.severity === "blocking" ? "Blocking" : "Warning"],
        [
          "Threshold",
          rule.value === null ? "—" : `${String(rule.value)}${rule.unit ? ` ${rule.unit}` : ""}`,
        ],
        ["Source", rule.source],
        ["Last verified", dateOnly(rule.lastVerified)],
      ]}
    />
  );
}

/** "View compliance details" modal, used from Live Overview and the accounts page. */
export function ComplianceDetailsModal({
  open,
  onClose,
  account,
  evaluation,
  providers,
}: {
  open: boolean;
  onClose: () => void;
  account: BrokerAccount;
  evaluation: ComplianceEvaluation;
  providers: ProviderPolicy[];
}) {
  const resetRules = useDesk((s) => s.resetRules);
  return (
    <Modal
      open={open}
      onClose={onClose}
      width="lg"
      title={`Compliance details — ${account.label}`}
      description="Simulated only. These results come from the rules and profile you maintain yourself, not from the provider."
      footer={
        <>
          <Button onClick={resetRules}>Restore default rules</Button>
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <InlineNote tone="warn">
          This application does not provide legal, regulatory, broker or prop-firm compliance
          advice. Confirm current rules with your provider before enabling automation anywhere.
        </InlineNote>

        <ComplianceSummary account={account} evaluation={evaluation} providers={providers} />

        <div>
          <SectionLabel>Rules evaluated</SectionLabel>
          <p className="mb-2 mt-1 text-[11px] text-subtle">
            Rules are data you own. Edit a threshold, record your source, or turn a rule off — except
            the paper-trading restriction, which this build keeps mandatory.
          </p>
          <ComplianceRuleList evaluation={evaluation} />
        </div>
      </div>
    </Modal>
  );
}
