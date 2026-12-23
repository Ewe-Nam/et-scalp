"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import type { JournalEvent, JournalEventType, Severity } from "@/lib/types";
import { useDesk } from "@/lib/store/useDesk";
import { useNow } from "@/lib/store/clock";
import { clockTime, dateTime, timeAgo } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody } from "@/components/ui/Card";
import { Badge, SimulatedTag } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState, KeyValueGrid } from "@/components/ui/Misc";
import { SelectField } from "@/components/ui/Field";
import { toCsv, downloadCsv } from "@/lib/csv";

const EVENT_LABEL: Record<JournalEventType, string> = {
  "bot.start": "Bot started",
  "bot.pause": "Bot paused",
  "bot.resume": "Bot resumed",
  "bot.stop": "Bot stopped",
  "bot.restart": "Bot restarted",
  "bot.emergency-stop": "Emergency stop",
  "bot.blocked": "Bot cannot trade",
  "signal.generated": "Strategy signal",
  "signal.rejected": "Signal rejected",
  "order.submitted": "Order submitted",
  "order.filled": "Fill",
  "order.closed": "Position closed",
  "order.partial-tp": "Partial take profit",
  "stop.moved": "Stop moved",
  "stop.loss-hit": "Stop loss",
  "risk.circuit-breaker": "Risk circuit breaker",
  "connection.error": "Connection error",
  "position.size-rejected": "Position size refused",
  "position.stop-rejected": "Stop change refused",
  "config.changed": "Configuration change",
  "compliance.check": "Compliance check",
  "compliance.start-blocked": "Start blocked (compliance)",
  "compliance.rule-breach": "Compliance rule breach",
  "compliance.profile-updated": "Compliance profile updated",
  "compliance.manual-intervention": "Manual intervention required",
  "compliance.evidence-recorded": "Restriction evidence recorded",
  "compliance.evidence-replaced": "Restriction evidence replaced",
  "compliance.evidence-invalidated": "Restriction evidence withdrawn",
  "compliance.evidence-rejected": "Restriction evidence refused",
  "engine.binding-changed": "Engine binding changed",
  "engine.degraded": "Engine entries unavailable",
  "engine.proposal-rejected": "Engine proposal refused",
  "strategy.assignment-unverified": "Assignment configuration unverified",
};

const COMPLIANCE_TYPES: JournalEventType[] = [
  "compliance.check",
  "compliance.start-blocked",
  "compliance.rule-breach",
  "compliance.profile-updated",
  "compliance.manual-intervention",
  "compliance.evidence-recorded",
  "compliance.evidence-replaced",
  "compliance.evidence-invalidated",
  "compliance.evidence-rejected",
];

const SEVERITY_TONE: Record<Severity, "long" | "warn" | "short" | "info"> = {
  success: "long",
  warning: "warn",
  error: "short",
  info: "info",
};

const GROUPS: Array<{ value: string; label: string; types: JournalEventType[] }> = [
  { value: "all", label: "All events", types: [] },
  {
    value: "bot",
    label: "Bot lifecycle",
    types: ["bot.start", "bot.pause", "bot.resume", "bot.stop", "bot.restart", "bot.emergency-stop"],
  },
  { value: "signals", label: "Signals", types: ["signal.generated", "signal.rejected"] },
  {
    value: "orders",
    label: "Orders and fills",
    types: [
      "order.submitted",
      "order.filled",
      "order.closed",
      "order.partial-tp",
      "stop.moved",
      "position.size-rejected",
      "position.stop-rejected",
      "stop.loss-hit",
    ],
  },
  { value: "risk", label: "Risk and connection", types: ["risk.circuit-breaker", "connection.error"] },
  { value: "config", label: "Configuration", types: ["config.changed"] },
  { value: "compliance", label: "Compliance events", types: COMPLIANCE_TYPES },
];

export default function JournalPage() {
  const now = useNow(5000);
  const journal = useDesk((s) => s.journal);
  const accounts = useDesk((s) => s.accounts);
  const [group, setGroup] = useState("all");
  const [severity, setSeverity] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [phaseFilter, setPhaseFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const providers = useDesk((s) => s.providers);

  /** Phases present on the accounts the operator has configured. */
  const phases = useMemo(() => {
    const set = new Set<string>();
    accounts.forEach((a) => {
      if (a.compliance?.phase) set.add(a.compliance.phase);
    });
    return [...set];
  }, [accounts]);

  /** Account lookup used by the provider and phase filters and by the export. */
  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );

  const rows = useMemo(() => {
    const types = GROUPS.find((g) => g.value === group)?.types ?? [];
    return journal.filter((e) => {
      const account = e.accountId ? accountById.get(e.accountId) : undefined;
      const provider = e.compliance?.providerId ?? account?.providerId ?? null;
      const phase = e.compliance?.phase ?? account?.compliance?.phase ?? null;
      return (
        (group === "all" || types.includes(e.type)) &&
        (severity === "all" || e.severity === severity) &&
        (accountFilter === "all" || e.accountId === accountFilter) &&
        (providerFilter === "all" || provider === providerFilter) &&
        (phaseFilter === "all" || phase === phaseFilter)
      );
    });
  }, [journal, group, severity, accountFilter, providerFilter, phaseFilter, accountById]);

  /** CSV export carrying the compliance state alongside each event. */
  const exportCsv = () => {
    const rowsOut = rows.map((e) => {
      const account = e.accountId ? accountById.get(e.accountId) : undefined;
      const profile = account?.compliance;
      return {
        timestamp: e.timestamp,
        event_type: e.type,
        severity: e.severity,
        account: account?.label ?? "",
        account_kind: account?.kind ?? "",
        symbol: e.symbol ?? "",
        message: e.message,
        compliance_provider: e.compliance?.providerId ?? account?.providerId ?? "",
        compliance_phase: e.compliance?.phase ?? profile?.phase ?? "",
        compliance_status: e.compliance?.status ?? "",
        compliance_rule: e.compliance?.ruleKey ?? "",
        compliance_review_state: profile?.reviewState ?? "",
        compliance_last_verified: profile?.lastVerified ?? "",
        data_mode: "SIMULATED",
      };
    });
    downloadCsv(toCsv(rowsOut), "et-scalp-journal-simulated.csv");
  };

  const accountLabel = (id: string | null) =>
    id ? (accounts.find((a) => a.id === id)?.label ?? id) : "All accounts";

  return (
    <div className="pb-4">
      <PageHeader
        title="Journal"
        description="An append-only record of what the bot did and why. Corrections appear as new events, never as edits."
        meta={
          <>
            <Badge tone="paper">Simulated activity</Badge>
            <Badge tone="neutral">{rows.length} events</Badge>
          </>
        }
        actions={
          <Button onClick={exportCsv} disabled={rows.length === 0}>
            Export CSV
          </Button>
        }
      />

      <Card className="mb-4">
        <CardBody className="grid gap-3 py-3 sm:grid-cols-3 xl:grid-cols-5">
          <SelectField
            label="Event type"
            value={group}
            onValueChange={setGroup}
            options={GROUPS.map((g) => ({ value: g.value, label: g.label }))}
          />
          <SelectField
            label="Severity"
            value={severity}
            onValueChange={setSeverity}
            options={[
              { value: "all", label: "All severities" },
              { value: "info", label: "Info" },
              { value: "success", label: "Success" },
              { value: "warning", label: "Warning" },
              { value: "error", label: "Error" },
            ]}
          />
          <SelectField
            label="Account"
            value={accountFilter}
            onValueChange={setAccountFilter}
            options={[{ value: "all", label: "All accounts" }, ...accounts.map((a) => ({ value: a.id, label: a.label }))]}
          />
          <SelectField
            label="Provider"
            value={providerFilter}
            onValueChange={setProviderFilter}
            options={[
              { value: "all", label: "All providers" },
              ...providers.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <SelectField
            label="Account phase"
            value={phaseFilter}
            onValueChange={setPhaseFilter}
            options={[
              { value: "all", label: "All phases" },
              ...phases.map((p) => ({ value: p, label: p })),
            ]}
          />
        </CardBody>
      </Card>

      {rows.length === 0 ? (
        <EmptyState
          title="No events match these filters"
          message="Widen the filters, or run the bot from the Live Overview to generate simulated events."
          action={
            <Button
              onClick={() => {
                setGroup("all");
                setSeverity("all");
                setAccountFilter("all");
                setProviderFilter("all");
                setPhaseFilter("all");
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <Card>
          <ol className="relative px-4 py-3 sm:px-5">
            <span className="absolute bottom-3 left-[1.47rem] top-3 w-px bg-line sm:left-[1.72rem]" aria-hidden />
            {rows.map((e) => (
              <JournalRow key={e.id} event={e} now={now} accountLabel={accountLabel(e.accountId)} />
            ))}
          </ol>
          <p className="flex items-center gap-2 border-t border-line bg-surface-2 px-4 py-2 text-[10.5px] text-subtle sm:px-5">
            <SimulatedTag /> Every entry describes a simulated action. No broker received any of these
            instructions.
          </p>
        </Card>
      )}
    </div>
  );
}

function JournalRow({
  event,
  now,
  accountLabel,
}: {
  event: JournalEvent;
  now: number;
  accountLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const tone = SEVERITY_TONE[event.severity];
  const dotClass =
    tone === "long" ? "bg-long" : tone === "warn" ? "bg-warn" : tone === "short" ? "bg-short" : "bg-info";

  return (
    <li className="relative flex gap-3 py-2.5">
      <span className="relative z-10 mt-1 flex h-3 w-3 shrink-0 items-center justify-center">
        <span className={cn("h-2.5 w-2.5 rounded-full ring-4 ring-[var(--surface)]", dotClass)} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="tabular text-[11px] text-subtle" title={dateTime(event.timestamp)}>
            {clockTime(event.timestamp)}
          </span>
          <Badge tone={tone}>{EVENT_LABEL[event.type]}</Badge>
          <span className="text-[10.5px] text-subtle">{accountLabel}</span>
          {event.compliance?.status ? (
            <Badge tone="neutral">{event.compliance.status}</Badge>
          ) : null}
          {event.symbol ? (
            <span className="text-[10.5px] font-medium text-muted">{event.symbol}</span>
          ) : null}
          <span className="ml-auto text-[10px] text-subtle">{timeAgo(event.timestamp, now)}</span>
        </div>

        <p className="mt-1 text-[12.5px] leading-relaxed text-fg">{event.message}</p>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-medium text-muted transition hover:text-fg"
        >
          <svg viewBox="0 0 12 12" className={cn("h-3 w-3 transition-transform", open && "rotate-90")} aria-hidden>
            <path d="M4.5 3 8 6l-3.5 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {open ? "Hide technical details" : "Technical details"}
        </button>

        {open ? (
          <div className="mt-1.5 rounded-lg border border-line bg-surface-2 px-3 py-2">
            <KeyValueGrid
              rows={[
                ["event.id", event.id],
                ["event.type", event.type],
                ["timestamp", event.timestamp],
                ...Object.entries(event.details).map(
                  ([k, v]) => [k, String(v)] as [string, string],
                ),
                ...(event.compliance
                  ? ([
                      ["compliance.provider", event.compliance.providerId ?? "—"],
                      ["compliance.phase", event.compliance.phase ?? "—"],
                      ["compliance.status", event.compliance.status ?? "—"],
                      ["compliance.rule", event.compliance.ruleKey ?? "—"],
                    ] as Array<[string, string]>)
                  : []),
              ]}
            />
          </div>
        ) : null}
      </div>
    </li>
  );
}
