"use client";

import { cn } from "@/lib/cn";
import type { Readiness, ReadinessCheck } from "@/lib/risk/readiness";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { CheckIcon, CrossIcon } from "@/components/shell/Icons";

const KIND_LABEL: Record<ReadinessCheck["kind"], string> = {
  operational: "Safety",
  compliance: "Compliance",
  authorization: "Authorisation",
};

/**
 * The single readiness list: operational safety checks, outstanding compliance
 * requirements and the per-account opt-in, scored together. A failing row is
 * always red — nothing here is advisory, because every row gates a simulated
 * start.
 */
export function PreflightChecklist({
  readiness,
  compact,
  title = "Readiness checklist",
}: {
  readiness: Readiness;
  compact?: boolean;
  title?: string;
}) {
  const { checks, ready, summary } = readiness;

  return (
    <Card>
      <CardHeader
        title={title}
        subtitle="Operational safety and compliance requirements together. The simulated bot cannot start until every row passes."
        actions={
          <Badge tone={ready ? "long" : "short"} dot>
            {summary}
          </Badge>
        }
      />
      <CardBody className={cn(compact ? "py-3" : undefined)}>
        <ul className="space-y-1.5">
          {checks.map((c) => (
            <li
              key={c.id}
              className={cn(
                "flex items-start gap-2.5 rounded-lg border px-3 py-2",
                c.passed ? "border-line bg-surface-2" : "border-short/35 bg-short-soft",
              )}
            >
              <span
                className={cn(
                  "mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full",
                  c.passed ? "bg-long text-white" : "bg-short text-white",
                )}
                aria-hidden
              >
                {c.passed ? <CheckIcon className="h-2.5 w-2.5" /> : <CrossIcon className="h-2.5 w-2.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={cn("text-[12px] font-medium", c.passed ? "text-fg" : "text-short")}
                  >
                    {c.label}
                  </span>
                  {c.kind !== "operational" ? (
                    <Badge tone="neutral">{KIND_LABEL[c.kind]}</Badge>
                  ) : null}
                </p>
                <p className="text-[11px] leading-snug text-muted">{c.detail}</p>
                {!c.passed && c.remedy ? (
                  <p className="mt-0.5 text-[10.5px] leading-snug text-subtle">{c.remedy}</p>
                ) : null}
              </div>
              {!c.passed && c.action ? (
                <span className="shrink-0 rounded-md border border-short/35 px-1.5 py-0.5 text-[10px] font-medium text-short">
                  {c.action}
                </span>
              ) : null}
              <span className="sr-only">{c.passed ? "Passed" : "Action required"}</span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
