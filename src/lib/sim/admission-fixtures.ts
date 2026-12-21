/**
 * Test fixtures for the admission gates. **Not production code.**
 *
 * Imported only by `*.test.ts`, never by the app, so nothing here reaches a
 * bundle. It exists because Master 04D made admission refuse any account
 * without genuine eligibility, which means every suite that opens a position
 * now needs an account that genuinely qualifies. Writing that record out four
 * times by hand would guarantee the four copies drifted.
 *
 * What it is NOT: a way to make an account eligible in the running desk.
 * These build plain objects for tests to pass in. There is no path from here
 * to the Durable Object, and an operator still has to enter real
 * account-specific evidence through the supported workflow before the real
 * desk will automate anything.
 */

import type {
  AutomationEligibility,
  BrokerAccount,
  Platform,
  ProviderPolicy,
  RestrictionEvidence,
  RuleKey,
} from "../types";

/** The authenticated operator the fixtures attribute evidence to. */
export const TEST_OPERATOR = "user-test-operator";

/**
 * A provider that permits automation on one platform and restricts nothing.
 *
 * The baseline for suites that are testing something else entirely — a
 * cooldown, a spread cap — and simply need the eligibility gate to pass so
 * the gate they care about is the one that fires.
 */
export function permissiveProvider(
  id = "test-provider",
  platform: Platform = "MT5",
): ProviderPolicy {
  return {
    id,
    name: "Test Provider",
    summary: "A fixture provider. Permits automation and states no restrictions.",
    platforms: {
      [platform]: {
        automation: "automation-capable",
        note: "Fixture policy.",
        userOverridden: false,
        updatedAt: null,
      },
    } as ProviderPolicy["platforms"],
    programs: [],
    phases: [],
    accountSizes: [],
    regions: [],
    ruleSourceHint: "Fixture. Not a real provider's terms.",
    restrictions: [],
  };
}

/**
 * One evidence record, bound to the account it is about and attributed to the
 * operator reading it.
 *
 * Every identifier is taken from the account rather than invented, because
 * that is exactly what the production check requires: evidence that names a
 * different account, provider or broker account number does not transfer.
 */
export function evidenceFor(
  account: Pick<BrokerAccount, "id" | "accountId" | "providerId">,
  key: RuleKey,
  over: Partial<RestrictionEvidence> = {},
): RestrictionEvidence {
  return {
    key,
    providerId: account.providerId ?? "",
    accountId: account.id,
    brokerAccountId: account.accountId,
    verifiedBy: TEST_OPERATOR,
    verifiedAt: new Date(Date.UTC(2026, 0, 1)).toISOString(),
    evidenceRef: `fixture evidence for ${key}`,
    expiresAt: null,
    recordedAt: new Date(Date.UTC(2026, 0, 1)).toISOString(),
    ...over,
  };
}

/**
 * An eligibility record that resolves every restriction the policy leaves
 * standing, for this account and this operator.
 */
export function eligibilityFor(
  account: Pick<BrokerAccount, "id" | "accountId" | "providerId">,
  policy: ProviderPolicy,
  over: Partial<AutomationEligibility> = {},
): AutomationEligibility {
  const keys = (policy.restrictions ?? [])
    .filter((r) => r.appliesWhileUnverified)
    .map((r) => r.key);
  return {
    posture: "eligible",
    verified: true,
    verifiedBy: TEST_OPERATOR,
    verifiedAt: new Date(Date.UTC(2026, 0, 1)).toISOString(),
    evidenceRef: "fixture eligibility",
    expiresAt: null,
    acknowledgedRestrictions: keys,
    verifiedRestrictions: keys.map((k) => evidenceFor(account, k)),
    ...over,
  };
}

/**
 * The common case: take an account, declare it on a provider, and give it an
 * eligibility record that genuinely satisfies that provider's policy.
 *
 * Returns the account and the registry together, because the two have to
 * agree — an eligibility record is only valid against the policy it was built
 * from.
 */
export function eligibleAccount(
  account: BrokerAccount,
  policy: ProviderPolicy = permissiveProvider(),
): { account: BrokerAccount; providers: ProviderPolicy[] } {
  const declared: BrokerAccount = { ...account, providerId: policy.id };
  return {
    account: {
      ...declared,
      automationEligibility: eligibilityFor(declared, policy),
    },
    providers: [policy],
  };
}
