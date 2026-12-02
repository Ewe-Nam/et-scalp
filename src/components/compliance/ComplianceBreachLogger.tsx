"use client";

import { useEffect } from "react";
import { useNow } from "@/lib/store/clock";
import { useCompliance } from "@/lib/store/selectors";
import { useDesk } from "@/lib/store/useDesk";
import { BEHAVIOUR_KEYS } from "@/lib/compliance/engine";

/** How often the selected account's observed behaviour is re-checked. */
const CHECK_MS = 15_000;

/**
 * Writes a journal entry when a behaviour rule starts failing against the
 * account's observed simulated activity.
 *
 * The evaluation itself is a pure selector, so the write happens here, in an
 * effect, and never during render. `syncComplianceBreaches` dedupes against the
 * breaches already recorded, so a re-render, a tab change or a page reload
 * never writes the same breach twice — and a breach that clears and returns is
 * recorded again.
 *
 * Scope: the selected account only. Risk and compliance state are account-
 * scoped everywhere on this desk, and evaluating every account on a timer would
 * be work nobody asked for.
 */
export function ComplianceBreachLogger() {
  const now = useNow(CHECK_MS);
  const hydrated = useDesk((s) => s.hydrated);
  const account = useDesk((s) => s.accounts.find((a) => a.id === s.selectedAccountId));
  const sync = useDesk((s) => s.syncComplianceBreaches);
  const compliance = useCompliance(now);

  useEffect(() => {
    // Before hydration the store still holds the seed, so logging here would
    // write breaches the operator has already seen.
    if (!hydrated || !account) return;

    const active = compliance.results
      .filter(
        (x) =>
          (x.outcome === "block" || x.outcome === "warn") &&
          BEHAVIOUR_KEYS.includes(x.rule.key) &&
          !!x.evidence,
      )
      .map((x) => ({
        ruleKey: x.rule.key,
        name: x.rule.name,
        detail: x.detail,
        evidence: x.evidence,
        blocking: x.outcome === "block",
      }));

    sync(account.id, active, {
      accountLabel: account.label,
      status: compliance.status,
      providerId: account.providerId,
      phase: account.compliance?.phase ?? null,
    });
  }, [hydrated, account, compliance, sync]);

  return null;
}
