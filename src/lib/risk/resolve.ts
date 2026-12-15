import type {
  BrokerAccount,
  EffectiveRules,
  Provenance,
  RiskField,
  RiskOverrideMap,
  RiskRuleSet,
  RiskScopeKind,
  ScopeRejection,
  StrategyProfile,
} from "../types";
import { validateOverride } from "./validate";

/**
 * Scope precedence, most specific first.
 *
 *   symbol  >  strategy  >  account  >  provider  >  global
 *
 * A field is taken from the first scope in that order that defines it; every
 * other field falls through to the global default. The resolver returns the
 * provenance of each field so the UI can explain *why* a value applies.
 *
 * `provider` joined in Phase A1, and its position is the whole point of it.
 * Above `account` it would let a provider-wide change silently overwrite a
 * limit an operator set deliberately on one account; below `global` it could
 * never bind at all. Between the two, it is a default for every account of a
 * provider that any individual account may still override.
 *
 * Desks that hold no `provider:` override key resolve exactly as they did
 * before, because an absent scope contributes nothing and the chain simply
 * continues to the next one.
 */
export const SCOPE_PRECEDENCE: RiskScopeKind[] = [
  "symbol",
  "strategy",
  "account",
  "provider",
  "global",
];

export const scopeKey = (kind: RiskScopeKind, key?: string): string =>
  kind === "global" ? "global" : `${kind}:${key ?? ""}`;

export interface ResolveContext {
  accountId?: string | null;
  symbol?: string | null;
  strategyId?: string | null;
  accounts?: BrokerAccount[];
  strategies?: StrategyProfile[];
  /**
   * The provider whose scope applies.
   *
   * Left out, it is derived from the resolved account, so every existing call
   * site gains the provider scope without being changed. Pass it explicitly
   * only to resolve for a provider with no account in hand — the provider
   * editor does this.
   */
  providerId?: string | null;
}

function labelFor(kind: RiskScopeKind, key: string | null | undefined, ctx: ResolveContext): string {
  switch (kind) {
    case "global":
      return "Global default";
    case "account": {
      const acc = ctx.accounts?.find((a) => a.id === key);
      return acc ? `Account — ${acc.label}` : "Account override";
    }
    case "symbol":
      return `Symbol — ${key}`;
    case "strategy": {
      const str = ctx.strategies?.find((s) => s.id === key);
      return str ? `Strategy — ${str.name}` : "Strategy override";
    }
    case "provider":
      return `Provider — ${key}`;
  }
}

/** The provider whose scope applies: the one given, else the account's. */
export function providerFor(ctx: ResolveContext): string | null {
  if (ctx.providerId !== undefined) return ctx.providerId;
  const account = ctx.accounts?.find((a) => a.id === ctx.accountId);
  return account?.providerId ?? null;
}

/** Ordered list of (scope kind, key) candidates for the current context. */
export function scopeChain(ctx: ResolveContext): Array<{ kind: RiskScopeKind; key?: string }> {
  const chain: Array<{ kind: RiskScopeKind; key?: string }> = [];
  if (ctx.symbol) chain.push({ kind: "symbol", key: ctx.symbol });
  if (ctx.strategyId) chain.push({ kind: "strategy", key: ctx.strategyId });
  if (ctx.accountId) chain.push({ kind: "account", key: ctx.accountId });
  const provider = providerFor(ctx);
  if (provider) chain.push({ kind: "provider", key: provider });
  chain.push({ kind: "global" });
  return chain;
}

export function resolveRules(
  defaults: RiskRuleSet,
  overrides: RiskOverrideMap,
  ctx: ResolveContext,
): EffectiveRules {
  const chain = scopeChain(ctx);
  const rules = { ...defaults } as RiskRuleSet;
  const provenance = {} as Record<RiskField, Provenance>;

  /**
   * Validate each patch once, before any field reads it.
   *
   * A rejected patch is not applied — and that does mean the field falls
   * through to whatever sits underneath, because the resolver has to return
   * a complete rule set for the screen to render. The safety is not in the
   * number: it is in `rejections`, which a caller must treat as a refusal to
   * authorise automation. `isSafe()` below is that check. Returning a looser
   * value *and saying nothing* would be the failure this guards against.
   */
  const rejections: ScopeRejection[] = [];
  const rejected = new Set<string>();
  const seen = new Set<string>();
  [...chain, { kind: "global" as RiskScopeKind, key: undefined }].forEach((step) => {
    const key = scopeKey(step.kind, step.key);
    if (seen.has(key)) return;
    seen.add(key);
    const patch = overrides[key];
    if (!patch) return;
    const issues = validateOverride(patch);
    if (issues.length > 0) {
      rejected.add(key);
      rejections.push({ scope: step.kind, scopeKey: key, issues });
    }
  });

  (Object.keys(defaults) as RiskField[]).forEach((field) => {
    let applied: Provenance = { source: "global", sourceLabel: "Global default" };
    for (const step of chain) {
      if (step.kind === "global") break;
      const key = scopeKey(step.kind, step.key);
      if (rejected.has(key)) continue;
      const patch = overrides[key];
      if (patch && patch[field] !== undefined) {
        // Narrow write: the override map is keyed by the same field union.
        (rules as unknown as Record<string, unknown>)[field] = patch[field];
        applied = { source: step.kind, sourceLabel: labelFor(step.kind, step.key, ctx) };
        break;
      }
    }
    provenance[field] = applied;
  });

  // Global overrides sit on top of the shipped defaults.
  const globalPatch = rejected.has("global") ? undefined : overrides.global;
  if (globalPatch) {
    (Object.keys(globalPatch) as RiskField[]).forEach((field) => {
      if (provenance[field].source === "global" && globalPatch[field] !== undefined) {
        (rules as unknown as Record<string, unknown>)[field] = globalPatch[field];
      }
    });
  }

  return { rules, provenance, rejections };
}

/**
 * Whether a resolution may be relied on to authorise anything.
 *
 * False when any override in the chain failed validation. A caller deciding
 * whether to automate must check this: the rules it was handed are renderable,
 * not trustworthy.
 */
export function isSafe(effective: EffectiveRules): boolean {
  return (effective.rejections?.length ?? 0) === 0;
}

/** How many fields a given scope currently overrides. */
export function overrideCount(overrides: RiskOverrideMap, kind: RiskScopeKind, key?: string): number {
  const patch = overrides[scopeKey(kind, key)];
  return patch ? Object.keys(patch).length : 0;
}
