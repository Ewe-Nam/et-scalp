"use client";

import type { BrokerAccount, ProviderPolicy } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";

/**
 * The badge row for an account. Wording is deliberately descriptive:
 * "Review required" and "Manual only" state what the operator's own settings
 * say, never that an account is approved, safe or compliant.
 */
export function AccountBadges({
  account,
  providers,
  compact,
}: {
  account: BrokerAccount;
  providers: ProviderPolicy[];
  /** Drops the mode badge where it is already shown nearby. */
  compact?: boolean;
}) {
  const profile = account.compliance;
  const provider = providers.find((p) => p.id === account.providerId);
  const manualOnly =
    account.kind === "prop-firm" &&
    provider?.platforms[account.platform]?.automation === "manual-only";
  const phase = profile?.phase ?? "";
  const funded = /funded/i.test(phase);
  const evaluation = /evaluation/i.test(phase);

  return (
    <>
      <Badge tone={account.kind === "prop-firm" ? "info" : "neutral"}>
        {account.kind === "prop-firm" ? provider?.name ?? "Prop firm" : "Broker"}
      </Badge>
      {!compact ? <Badge tone="paper">{account.mode}</Badge> : null}
      {evaluation ? <Badge tone="neutral">Evaluation</Badge> : null}
      {funded ? <Badge tone="accent">Funded</Badge> : null}
      {profile && profile.reviewState === "review-required" ? (
        <Badge tone="warn">Review required</Badge>
      ) : null}
      {profile && profile.reviewState === "restricted" ? (
        <Badge tone="short">Restricted</Badge>
      ) : null}
      {manualOnly ? <Badge tone="warn">Manual only</Badge> : null}
    </>
  );
}
