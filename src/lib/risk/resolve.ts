import type {
  BrokerAccount,
  EffectiveRules,
  Provenance,
  RiskField,
  RiskOverrideMap,
  RiskRuleSet,
  RiskScopeKind,
  StrategyProfile,
} from "../types";

/**
 * Scope precedence, most specific first.
 *
 *   symbol  >  strategy  >  account  >  global
 *
 * A field is taken from the first scope in that order that defines it; every
 * other field falls through to the global default. The resolver returns the
 * provenance of each field so the UI can explain *why* a value applies.
 */
export const SCOPE_PRECEDENCE: RiskScopeKind[] = ["symbol", "strategy", "account", "global"];

export const scopeKey = (kind: RiskScopeKind, key?: string): string =>
  kind === "global" ? "global" : `${kind}:${key ?? ""}`;

export interface ResolveContext {
  accountId?: string | null;
  symbol?: string | null;
  strategyId?: string | null;
  accounts?: BrokerAccount[];
  strategies?: StrategyProfile[];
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
  }
}

/** Ordered list of (scope kind, key) candidates for the current context. */
export function scopeChain(ctx: ResolveContext): Array<{ kind: RiskScopeKind; key?: string }> {
  const chain: Array<{ kind: RiskScopeKind; key?: string }> = [];
  if (ctx.symbol) chain.push({ kind: "symbol", key: ctx.symbol });
  if (ctx.strategyId) chain.push({ kind: "strategy", key: ctx.strategyId });
  if (ctx.accountId) chain.push({ kind: "account", key: ctx.accountId });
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

  (Object.keys(defaults) as RiskField[]).forEach((field) => {
    let applied: Provenance = { source: "global", sourceLabel: "Global default" };
    for (const step of chain) {
      if (step.kind === "global") break;
      const patch = overrides[scopeKey(step.kind, step.key)];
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
  const globalPatch = overrides.global;
  if (globalPatch) {
    (Object.keys(globalPatch) as RiskField[]).forEach((field) => {
      if (provenance[field].source === "global" && globalPatch[field] !== undefined) {
        (rules as unknown as Record<string, unknown>)[field] = globalPatch[field];
      }
    });
  }

  return { rules, provenance };
}

/** How many fields a given scope currently overrides. */
export function overrideCount(overrides: RiskOverrideMap, kind: RiskScopeKind, key?: string): number {
  const patch = overrides[scopeKey(kind, key)];
  return patch ? Object.keys(patch).length : 0;
}
