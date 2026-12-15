/**
 * Prop-firm provider registry.
 *
 * IMPORTANT — this file is a *configuration seed*, not a statement of fact about
 * any provider's current rules. ET Scalp does not provide legal,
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
    kind: "prop-firm",
    restrictions: [
      {
        key: "account-eligibility-review",
        statement:
          "Expert Advisor use is reported to be permitted only on accounts below a stated " +
          "size threshold, with larger accounts traded manually. Sources disagree on the " +
          "threshold and on whether it applies to every programme.",
        confidence: "disputed",
        sourceRef:
          "Confirm the current size rule for your exact programme with FundedNext in writing.",
        evidenceRequirement:
          "A written statement from FundedNext, naming this account's programme and size, confirming whether an Expert Advisor may run on it.",
        appliesWhileUnverified: true,
      },
      {
        key: "ea-addon-confirmed",
        statement:
          "Expert Advisor use is reported to require a separate, non-refundable paid add-on, " +
          "distinct from the challenge fee.",
        confidence: "reported",
        sourceRef: "Confirm whether the add-on is active on your account with FundedNext.",
        evidenceRequirement:
          "A FundedNext receipt or account page showing the Expert Advisor add-on " +
          "active on this specific account.",
        appliesWhileUnverified: true,
      },
      {
        key: "strategy-identity-required",
        statement:
          "Running identical configurations across your own accounts is reported not to be " +
          "permitted. Each account is expected to carry its own settings.",
        confidence: "reported",
        sourceRef: "Confirm the configuration rule for your programme with FundedNext.",
        evidenceRequirement:
          "A written statement from FundedNext on configuration reuse, together with " +
          "the distinct configuration recorded for this account.",
        appliesWhileUnverified: true,
      },
    ],
  },
  /**
   * XM — broker.
   *
   * Manual-only on every platform, and that is a deliberate reading rather
   * than a gap. The XM Client Agreement states that clients may not use
   * automated software, algorithms, trading signals or trading strategies
   * other than those XM makes available, without XM's prior written consent.
   * Commentary sites widely say the opposite and contradict each other; the
   * agreement is the authoritative document and the downside of being wrong
   * is a breached client agreement on a live account.
   *
   * XM also operates several regulated entities with different agreements, so
   * which one governs an account has to be established before consent can
   * even be sought. Until an operator records that consent as evidence, every
   * XM account here is manual-only.
   */
  {
    id: "xm",
    name: "XM",
    summary:
      "Retail broker offering MT4 and MT5 accounts across several regulated entities. " +
      "Automated trading requires the provider's prior written consent.",
    platforms: {
      MT4: policy(
        "manual-only",
        "The XM Client Agreement requires XM's prior written consent before automated software is used. Manual-only until you hold and record that consent.",
      ),
      MT5: policy(
        "manual-only",
        "The XM Client Agreement requires XM's prior written consent before automated software is used. Manual-only until you hold and record that consent.",
      ),
      cTrader: policy("manual-only", "Not offered under this profile. Treated as manual-only."),
      "Match-Trader": policy(
        "manual-only",
        "Not offered under this profile. Treated as manual-only.",
      ),
    },
    programs: ["Standard", "Micro", "Ultra Low", "Shares", "Other / not listed"],
    phases: ["Live", "Demo", "Not sure"],
    accountSizes: [],
    regions: [
      "United Kingdom",
      "European Union",
      "Australia",
      "Middle East",
      "Africa",
      "Asia-Pacific",
      "Other / not listed",
    ],
    ruleSourceHint:
      "Identify which XM entity holds your account, then record the written consent XM gave you.",
    kind: "broker",
    restrictions: [
      {
        key: "account-eligibility-review",
        statement:
          "The XM Client Agreement states that clients may not use automated software, " +
          "algorithms, trading signals or trading strategies other than those XM makes " +
          "available, without XM's prior written consent.",
        confidence: "reported",
        sourceRef:
          "XM Client Agreement / XMGlobal Client Agreement. Identify your contracting entity, " +
          "then obtain and record written consent.",
        evidenceRequirement:
          "XM's prior written consent for automated trading, naming the entity that " +
          "holds this account. Consent does not by itself change the manual-only " +
          "platform policy, which stays until it is changed deliberately.",
        appliesWhileUnverified: true,
      },
    ],
  },
  /**
   * Exness — broker.
   *
   * The one provider in this registry whose automation posture depends on how
   * the account is reached rather than on which platform it runs. Exness
   * publishes a signed REST and WebSocket Trader API that a Durable Object can
   * call directly, so REST and an MT5 terminal are two different permissions
   * over the same account — which is why this entry declares `transports`.
   *
   * REST is marked automation-capable, but that is the *provider's* posture,
   * not a statement about any particular account: API access needs keys the
   * account holder has been granted, and which account types qualify is not
   * documented. Per-account eligibility still has to be recorded, and the
   * restriction below keeps that from being skipped.
   */
  {
    id: "exness",
    name: "Exness",
    summary:
      "Retail broker offering MT4 and MT5 accounts, and a signed REST and WebSocket " +
      "Trader API for accounts granted API access.",
    platforms: {
      MT4: policy(
        "manual-only",
        "Terminal execution is not configured in this build. Treated as manual-only.",
      ),
      MT5: policy(
        "manual-only",
        "Terminal execution is not configured in this build. Treated as manual-only.",
      ),
      cTrader: policy("manual-only", "Not offered under this profile. Treated as manual-only."),
      "Match-Trader": policy(
        "manual-only",
        "Not offered under this profile. Treated as manual-only.",
      ),
    },
    programs: ["Standard", "Standard Cent", "Pro", "Raw Spread", "Zero", "Other / not listed"],
    phases: ["Live", "Demo", "Not sure"],
    accountSizes: [],
    regions: [
      "United Kingdom",
      "European Union",
      "Middle East",
      "Africa",
      "Asia-Pacific",
      "Other / not listed",
    ],
    ruleSourceHint:
      "Record which API permissions your account actually holds, and the key's scope and expiry.",
    kind: "broker",
    transports: {
      "exness-rest": {
        automation: "automation-capable",
        note:
          "Potentially automation-capable where the account holds API access with a " +
          "write-scoped key. Record the permissions the account actually has.",
      },
      "mt5-terminal": {
        automation: "manual-only",
        note: "Terminal execution is not configured in this build. Treated as manual-only.",
      },
    },
    restrictions: [
      {
        key: "account-eligibility-review",
        statement:
          "Which Exness account types qualify for Trader API access is not documented, and " +
          "a write-scoped key covers exactly one account. Confirm the permissions your " +
          "account actually holds before relying on them.",
        confidence: "reported",
        sourceRef:
          "Exness API Developer Portal. Record the key scope, its expiry and its allowed IPs.",
        evidenceRequirement:
          "Confirmation that THIS account holds Trader API access, together with the " +
          "write scope, expiry and allowed IPs of the key issued for it. Provider-level " +
          "REST capability is not evidence about an individual account.",
        appliesWhileUnverified: true,
      },
      {
        // Recorded as its own restriction because it is a different question
        // from "may this account use the API": it asks where a first order
        // would land. `LIVE-EXECUTION-SCOPE.md` calls the absence of a
        // documented demo environment the single biggest open risk, and if
        // access is live-only then the first order is real money.
        key: "paper-trading-only",
        statement:
          "No demo or sandbox environment is documented for the Trader API. If API " +
          "access is live-only, a first order would be placed with real money.",
        confidence: "reported",
        sourceRef:
          "Exness API Developer Portal. Establish whether a non-live environment exists.",
        evidenceRequirement:
          "Confirmation from Exness of a non-live environment for this account, with the " +
          "host or key that reaches it. Until that exists, this account stays restricted.",
        appliesWhileUnverified: true,
      },
    ],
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
