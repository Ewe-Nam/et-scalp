"use client";

import { useState } from "react";
import { useDesk } from "@/lib/store/useDesk";
import { useCompliance } from "@/lib/store/selectors";
import { useNow } from "@/lib/store/clock";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { InlineNote } from "@/components/ui/Misc";
import {
  ComplianceDetailsModal,
  ComplianceSummary,
} from "@/components/compliance/ComplianceDetails";

/**
 * Account-specific compliance summary, shown under the compliance limits in
 * Position Control so a conflict between a configured limit and a recorded rule
 * is visible where it is edited.
 */
export function AccountComplianceSummary() {
  const now = useNow(5000);
  const providers = useDesk((s) => s.providers);
  const account = useDesk((s) => s.accounts.find((a) => a.id === s.selectedAccountId));
  const evaluation = useCompliance(now, account?.id);
  const [open, setOpen] = useState(false);

  if (!account) return null;

  const conflicts = [...evaluation.blocks, ...evaluation.warnings];

  return (
    <>
      <Card>
        <CardHeader
          title={`Compliance summary — ${account.label}`}
          subtitle="How the limits above read against the rules you maintain for this account."
          actions={
            <Button size="sm" onClick={() => setOpen(true)}>
              View compliance details
            </Button>
          }
        />
        <CardBody className="space-y-3">
          <ComplianceSummary account={account} evaluation={evaluation} providers={providers} />

          {conflicts.length > 0 ? (
            <div className="space-y-2">
              {conflicts.slice(0, 5).map((c) => (
                <InlineNote key={c.rule.id} tone={c.outcome === "block" ? "short" : "warn"}>
                  <strong className="font-semibold">{c.rule.name}.</strong> {c.detail}
                  {c.remedy ? ` ${c.remedy}` : ""}
                </InlineNote>
              ))}
            </div>
          ) : (
            <InlineNote tone="paper">
              No rule currently conflicts with the limits configured here, based on your own
              settings. Verify current provider rules before relying on that.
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
