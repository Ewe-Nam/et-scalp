/**
 * Prop-firm provider registry.
 *
 * IMPORTANT — this file is a *configuration seed*, not a statement of fact about
 * any provider's current rules. Sentinel Trade Desk does not provide legal,
 * regulatory, broker or prop-firm compliance advice. Program rules differ by
 * program, country, account size, platform and enabled add-ons, and they change
 * without notice. Everything here is a starting point that the account owner is
 * expected to review, edit and verify against the provider directly.
 *
 * Adding another provider: append a `ProviderPolicy` to `SEED_PROVIDERS`. No
 * other file needs to change — the editor, the rule engine and the status UI all
 * read the registry.
 */

import type { Platform, PlatformPolicy, ProviderPolicy } from "../types";

/**
 * The single piece of wording the compliance step must always show. Quoted
 * verbatim wherever a FundedNext profile is created or edited.
 */
export const FUNDEDNEXT_DISCLAIMER =
  "Automation eligibility depends on your exact FundedNext program, platform, " +
  "account size, jurisdiction, and enabled add-ons. Confirm current rules with " +
  "FundedNext before enabling automation.";

/** Generic wording used for any prop-firm provider. */
export const PROP_FIRM_DISCLAIMER =
  "These settings describe what you have entered and confirmed. They are not " +
  "advice and have not been checked with the provider. Verify current rules " +
  "with the provider before enabling automation.";

const policy = (
  automation: PlatformPolicy["automation"],
  note: string,
): PlatformPolicy => ({ automation, note, userOverridden: false, updatedAt: null });

export const SEED_PROVIDERS: ProviderPolicy[] = [
  {
    id: "fundednext",
    name: "FundedNext",
    summary:
      "Proprietary trading firm offering evaluation and funded accounts across " +
      "several platforms. Program terms are set by the provider.",
    platforms: {
      MT4: policy(
        "automation-capable",
        "Potentially automation-capable, subject to account and program eligibility. Confirm with the provider.",
      ),
      MT5: policy(
        "automation-capable",
        "Potentially automation-capable, subject to account and program eligibility. Confirm with the provider.",
      ),
      cTrader: policy(
        "manual-only",
        "Treated as manual-only for this profile. Change this only after you have independently verified the provider's current policy.",
      ),
      "Match-Trader": policy(
        "manual-only",
        "Treated as manual-only for this profile. Change this only after you have independently verified the provider's current policy.",
      ),
    },
    programs: [
      "Evaluation — 2 Step",
      "Evaluation — 1 Step",
      "Express Program",
      "Stellar Program",
      "Instant Funded",
      "Other / not listed",
    ],
    phases: [
      "Evaluation — Phase 1",
      "Evaluation — Phase 2",
      "Funded",
      "Not sure",
    ],
    accountSizes: [6000, 15000, 25000, 50000, 100000, 200000],
    regions: [
      "United Kingdom",
      "European Union",
      "United States",
      "Canada",
      "Middle East",
      "Africa",
      "Asia-Pacific",
      "Other / not listed",
    ],
    ruleSourceHint:
      "Paste the link to the specific rule page or the support ticket you confirmed it in.",
  },
];

export function findProvider(
  providers: ProviderPolicy[],
  id: string | null | undefined,
): ProviderPolicy | undefined {
  if (!id) return undefined;
  return providers.find((p) => p.id === id);
}

export function platformPolicy(
  provider: ProviderPolicy | undefined,
  platform: Platform,
): PlatformPolicy | undefined {
  return provider?.platforms[platform];
}

/** Non-promotional label for a platform's automation posture. */
export function automationLabel(p: PlatformPolicy | undefined): string {
  if (!p) return "No provider policy recorded";
  return p.automation === "automation-capable"
    ? "Configured as potentially automation-capable — verify current provider rules"
    : "Configured as manual-only under your current settings";
}
