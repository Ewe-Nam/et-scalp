# Phase 2 report — FundedNext compliance layer

**Status:** complete. `npm run typecheck` and `npm run build` both pass; verified in the browser at
1348 px and 375 px.
**Scope:** an extension of the existing dashboard. Nothing from Phase 1 was restarted, replaced or
removed — every screen, control and behaviour it shipped still works the same way.
**Still paper-trading only.** No execution path was added. No credential field was added.

> This application does not provide legal, regulatory, broker or prop-firm compliance advice.
> Everything the compliance layer shows is the operator's own configuration, evaluated against the
> operator's own rule rows. **Policies must be verified with the provider before use.**

---

## 1. What changed

### New domain model (`src/lib/types.ts`)

- `Platform` widened to `MT4 | MT5 | cTrader | Match-Trader`, with a `PLATFORMS` constant.
- `AccountKind = "broker" | "prop-firm"`; `BrokerAccount` gained `kind`, `providerId`,
  `automationEnabled` and an optional `compliance: ComplianceProfile`.
- `ComplianceProfile`, `ComplianceRule`, `RuleResult`, `ComplianceEvaluation`, `ProviderPolicy`,
  `PlatformPolicy`, `ComplianceStatus`, `RuleKey`, `AddonState`.
- `RiskRuleSet` gained four compliance limits — `minHoldingSeconds`, `maxTradesPerHour`,
  `maxOrdersPerMinute`, `maxConcurrentExposurePct` — so they inherit the existing
  symbol > strategy > account > global precedence and provenance for free.
- Five `compliance.*` journal event types, an optional `compliance` payload on `JournalEvent`, and
  two compliance alert kinds.

### New compliance module (`src/lib/compliance/`)

| File | Contents |
| --- | --- |
| `providers.ts` | Provider registry (FundedNext seeded), per-platform automation policy, the two disclaimer strings, lookup helpers |
| `rules.ts` | 16 default `ComplianceRule` rows, scope filtering, scope labels |
| `engine.ts` | `evaluateCompliance(ctx)` — per-rule outcome, remedy, overall status, `startPermitted`, blocked reasons |

Rules are data. The engine switches on `key`; everything else — scope, severity, threshold, source,
verification date, enabled — is a stored field the account owner edits. `paper-trading-only` is
`locked` and the store's `toggleRule` / `setRuleValue` / `removeRule` all refuse to modify it.

### Store (`src/lib/store/useDesk.ts`, `selectors.ts`)

- New state: `rules`, `providers`. Persist `version` bumped to 3.
- New actions: `setAccountCompliance`, `setAutomationEnabled`, `upsertRule`, `toggleRule`,
  `setRuleValue`, `removeRule`, `resetRules`, `setPlatformPolicy`.
- `logEvent` takes an optional compliance context.
- New selector `useCompliance(now, accountId?)`; `useAccountAlerts` now derives
  `compliance-review` and `compliance-breach` alerts, still account-scoped.

### Components

| Component | Purpose |
| --- | --- |
| `compliance/ComplianceProfileStep` | The profile step, shown on create **and** edit, carrying the required FundedNext wording verbatim |
| `compliance/ComplianceStatusCard` | Live Overview status card — status, counts, phase, platform, add-ons, last verification |
| `compliance/ComplianceDetails` | Shared summary, the editable rule list, and the "View compliance details" modal |
| `compliance/AccountComplianceSummary` | Account-specific summary and conflict warnings inside Position Control |
| `compliance/AccountBadges` | Broker / Prop Firm / Paper / Evaluation / Funded / Review required / Manual only |
| `accounts/AccountDetailsDrawer` | Settings · Risk limits · Compliance · Activity, account number masked by default |

### Changed components

`AccountEditor` (account type, provider, platform select, profile step, funded-phase confirmation),
`AccountCard` and `/accounts` (badges, Details, review counter, Type column),
`PositionControlWorkspace` (Compliance limits card, compliance summary, four new summary rows),
`LiveOverviewWorkspace` (status badge, status card, three-way start gating),
`BotControls` (start/resume/restart gated, reason named),
`/journal` (compliance group, provider and phase filters, compliance badge and details, CSV export),
`/history` (provider and phase filters, compliance columns in the CSV),
`validate.ts` (validation for the four new limits), `seed.ts`, plus a new generic `lib/csv.ts`.

---

## 2. Requirements and how they are met

| Requirement | Where |
| --- | --- |
| Standard broker / prop-firm account type, provider field, FundedNext seeded, extensible | `AccountEditor`, `providers.ts` |
| Compliance profile on create **and** edit, with the exact disclaimer | `ComplianceProfileStep`, `FUNDEDNEXT_DISCLAIMER` |
| All eleven required profile inputs | `ComplianceProfile` — all are required to save |
| No pre-approval; default "Compliance review required" | `emptyComplianceProfile`, seeded account, `setKind` |
| MT4/MT5 potentially automation-capable; cTrader/Match-Trader manual-only | `SEED_PROVIDERS.fundednext.platforms` |
| Manual-only / incomplete / under review disables start, reason stated | `LiveOverviewWorkspace` + `BotControls` |
| Data-driven rules across five scopes | `ComplianceRule.scope`, `rulesForAccount` |
| All fourteen named FundedNext rules | `SEED_RULES` (16 rows incl. the locked build rule) |
| Rules editable by the owner except the paper-trading restriction | `ComplianceRuleList`; `locked` guard in the store |
| Compliance limits in Position Control, editable, with conflict warnings | Compliance limits card + `AccountComplianceSummary` |
| Blocking rule prevents simulated bot start | `evaluateCompliance().startPermitted` → `canStart` |
| Compliance status card with all required fields and a details modal | `ComplianceStatusCard`, `ComplianceDetailsModal` |
| Five simulated rule events in the journal | `SEED_COMPLIANCE_JOURNAL` |
| Account badges, details drawer, masked IDs | `AccountBadges`, `AccountDetailsDrawer` |
| Compliance event type, filters, CSV with compliance state | `/journal`, `/history` |
| Qualified language throughout | See §4 |
| Confirmations for limits, phase change, enabling controls | `ConfirmDialog` in editor and drawer |
| No copy trading, mirroring, messaging, cross-account automation | Absent, and recorded as global rules |

---

## 3. Test results

**Static.** `npx tsc --noEmit` — clean. `npx next build` — compiled, linted and type-checked,
9 static routes, 102 kB shared JS (largest route `/bot` at 147 kB first load).

**Browser (manual, dev server, fresh `localStorage`).**

| Check | Result |
| --- | --- |
| Seeded FundedNext account appears with Prop-firm, Evaluation, Review required badges | Pass |
| Accounts header shows "1 awaiting compliance review" | Pass |
| Phase-1 broker accounts unchanged — Eligible, 4 rules passed, controls available | Pass |
| FundedNext on Live Overview: Review Required, 13 passed / 1 warning / 2 blocking | Pass |
| Start, Resume and Restart all disabled for that account | Pass |
| Reason shown: "2 blocking compliance rule(s): Account eligibility review required, EA add-on confirmed." | Pass |
| Platform switched to cTrader → status becomes **Restricted**, manual-only reason shown | Pass |
| Compliance limits card and account summary render in Position Control | Pass |
| Journal: compliance group filter returns the 4 seeded compliance events; provider and phase filters populated | Pass |
| Account editor shows the FundedNext profile step with the required disclaimer verbatim | Pass |
| No horizontal overflow at 375 px on `/bot` | Pass |

---

## 4. Language audit

Searched for the forbidden bare terms. The UI uses:

- *"Configured as eligible — verify current provider rules"*, never "approved".
- *"Configured as potentially automation-capable"*, never "allowed".
- *"Recorded as enabled"* / *"Recorded as not enabled"* / *"Unknown"* for add-ons.
- *"Based on the settings you maintain"* on every status surface.
- *"Simulated only"* on the status card, the details modal, the rule list and both CSV exports.

The word "compliant" appears nowhere as a claim about an account. "Compliance" is used only as the
name of the feature (compliance profile, compliance limits, compliance review), and every surface
that uses it carries the qualifier in the same block.

---

## 5. Known limitations

1. **Rules are evaluated against configuration, not behaviour.** `max-trades-per-hour`,
   `max-orders-per-minute` and `min-holding-time` compare your *configured caps* against your
   *recorded thresholds*. They do not count actual simulated trades, because nothing in this build
   opens positions automatically (the Phase 1 limitation — the tick loop is a random walk and stops
   do not fire — is unchanged).
2. **No live rule feed.** `lastVerified` and `source` are free text the operator maintains. Nothing
   fetches a provider's published rules, and nothing warns that a verification date has gone stale.
3. **Rule rows are global, filtered by scope.** There is no per-account rule *editor* yet — a rule
   added at account scope must be created through `upsertRule`; the UI edits existing rows only.
4. **Phase transitions are detected by name.** `isFundedPhase` matches `/funded/i` against the phase
   string. A custom phase label that does not contain "funded" will not trigger the confirmation.
5. **One provider is seeded.** The architecture takes more, but only FundedNext ships, and its
   programs, sizes and regions are plausible placeholders the operator is expected to correct.
6. **Persistence is still browser-local.** Compliance profiles, rule edits and platform-policy
   overrides live in `localStorage` with everything else. Clearing site data resets them, and there
   is no audit trail of who changed a rule or when beyond `lastVerified`.
7. **The journal is still immutable only by convention.** Compliance events are appended like any
   other, but the hash-chained store remains future work.
8. **No automated tests.** Verification is a passing type check, a passing production build and the
   manual browser pass in §3.

---

## 6. Suggested next steps

1. **Enforce the behaviour limits.** Move the tick loop into a simulation engine that applies the
   resolved rule set, then count real simulated trades per hour and real holding times, so the
   frequency and holding-time rules bind instead of describing intent.
2. **Verification staleness.** Warn when `lastVerified` is older than a configurable window, and
   surface it as a warning-severity rule rather than a silent field.
3. **Per-account rule editor.** A UI for adding and re-scoping rules, not just editing the shipped
   rows.
4. **Second provider.** Add one more prop firm to prove the registry boundary, with its own platform
   policy and program list.
5. **Compliance export.** A point-in-time pack (profile, rule rows, sources, verification dates,
   evaluation result) so a review can be reconstructed later.
6. **Unit tests** for `evaluateCompliance` across the status matrix, and for the locked-rule guard.
