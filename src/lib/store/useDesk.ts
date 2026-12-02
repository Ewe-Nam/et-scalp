"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type {
  BotState,
  BrokerAccount,
  ComplianceProfile,
  ComplianceRule,
  ComplianceStatus,
  RuleKey,
  ClosedTrade,
  DeskAlert,
  JournalEvent,
  JournalEventType,
  RiskOverrideMap,
  RiskRuleSet,
  PlatformAutomation,
  Platform,
  ProviderPolicy,
  RiskScopeKind,
  Severity,
  SimulatedPosition,
  StrategyProfile,
  Timeframe,
} from "../types";
import {
  DEFAULT_RULES,
  SEED_ACCOUNTS,
  SEED_ALERTS,
  SEED_CLOSED_TRADES,
  SEED_JOURNAL,
  SEED_NOW_MS,
  SEED_OVERRIDES,
  SEED_POSITIONS,
  SEED_STRATEGIES,
} from "../mock/seed";
import { SEED_PROVIDERS } from "../compliance/providers";
import { SEED_RULES } from "../compliance/rules";
import { scopeKey } from "../risk/resolve";

export type Theme = "light" | "dark";
export type WorkspaceTab = "strategy" | "position-control" | "live";

let idCounter = 0;
export const newId = (prefix: string): string => {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
};

export interface DeskState {
  hydrated: boolean;

  /* data */
  accounts: BrokerAccount[];
  strategies: StrategyProfile[];
  defaults: RiskRuleSet;
  overrides: RiskOverrideMap;
  positions: SimulatedPosition[];
  closedTrades: ClosedTrade[];
  journal: JournalEvent[];
  alerts: DeskAlert[];
  /** Data-driven compliance rules. Editable by the account owner. */
  rules: ComplianceRule[];
  /** Prop-firm provider registry, including per-platform automation policy. */
  providers: ProviderPolicy[];

  /* ui / session */
  theme: Theme;
  selectedAccountId: string;
  selectedSymbol: string;
  timeframe: Timeframe;
  activeStrategyId: string;
  workspaceTab: WorkspaceTab;
  scopeKind: RiskScopeKind;
  scopeTargetAccount: string;
  scopeTargetSymbol: string;
  scopeTargetStrategy: string;
  rightPanelOpen: boolean;
  botState: BotState;
  lastHeartbeat: number;
  /** Wall-clock anchor the seeded timestamps are currently expressed against. */
  dataEpoch: number;

  /* actions */
  setTheme: (t: Theme) => void;
  selectAccount: (id: string) => void;
  selectSymbol: (s: string) => void;
  setTimeframe: (t: Timeframe) => void;
  setWorkspaceTab: (t: WorkspaceTab) => void;
  setActiveStrategy: (id: string) => void;
  setScope: (patch: Partial<Pick<DeskState, "scopeKind" | "scopeTargetAccount" | "scopeTargetSymbol" | "scopeTargetStrategy">>) => void;
  toggleRightPanel: () => void;

  upsertAccount: (account: BrokerAccount) => void;
  removeAccount: (id: string) => void;
  toggleAccount: (id: string, enabled: boolean) => void;
  /** Writes the operator-maintained compliance profile for a prop-firm account. */
  setAccountCompliance: (id: string, profile: ComplianceProfile | undefined) => void;
  /** Operator opt-in to the simulated bot controls for one account. */
  setAutomationEnabled: (id: string, enabled: boolean) => void;

  upsertRule: (rule: ComplianceRule) => void;
  toggleRule: (id: string, enabled: boolean) => void;
  setRuleValue: (id: string, patch: Partial<ComplianceRule>) => void;
  removeRule: (id: string) => void;
  resetRules: () => void;
  /** Operator override of a provider's per-platform automation policy. */
  setPlatformPolicy: (providerId: string, platform: Platform, automation: PlatformAutomation) => void;

  upsertStrategy: (strategy: StrategyProfile) => void;
  duplicateStrategy: (id: string) => void;
  renameStrategy: (id: string, name: string) => void;
  removeStrategy: (id: string) => void;

  setDefaults: (patch: Partial<RiskRuleSet>) => void;
  setOverride: (kind: RiskScopeKind, key: string | undefined, patch: Partial<RiskRuleSet>) => void;
  clearOverrideField: (kind: RiskScopeKind, key: string | undefined, field: keyof RiskRuleSet) => void;
  clearScope: (kind: RiskScopeKind, key?: string) => void;

  closePosition: (id: string) => void;
  closeAllPositions: (accountId?: string) => void;
  modifyPosition: (id: string, patch: Partial<Pick<SimulatedPosition, "stopLoss" | "lots">>) => void;
  tickPrices: (now: number) => void;

  setBotState: (state: BotState, note?: string) => void;
  logEvent: (
    type: JournalEventType,
    severity: Severity,
    message: string,
    details?: JournalEvent["details"],
    accountId?: string | null,
    symbol?: string | null,
    compliance?: JournalEvent["compliance"],
  ) => void;
  acknowledgeAlert: (id: string) => void;
  /**
   * Keys (`accountId:ruleKey`) of behaviour breaches already written to the
   * journal, so a re-render or a reload never writes the same breach twice.
   * A key drops out when its breach clears, so a recurrence is logged again.
   */
  loggedBreaches: string[];
  /**
   * Reconciles the journal with the behaviour breaches currently observed on
   * one account. Writes one event per newly appearing breach and nothing at all
   * when the set is unchanged.
   */
  syncComplianceBreaches: (
    accountId: string,
    active: Array<{
      ruleKey: RuleKey;
      name: string;
      detail: string;
      evidence?: string;
      blocking: boolean;
    }>,
    context: {
      accountLabel: string;
      status: ComplianceStatus;
      providerId: string | null;
      phase: string | null;
    },
  ) => void;
  resetDemoData: () => void;
  /** Shifts every seeded timestamp forward so demo data always reads as recent. */
  rebaseTimestamps: (target: number) => void;
}

const shift = (iso: string, delta: number) => new Date(new Date(iso).getTime() + delta).toISOString();

const seedState = () => ({
  accounts: SEED_ACCOUNTS,
  strategies: SEED_STRATEGIES,
  defaults: DEFAULT_RULES,
  overrides: SEED_OVERRIDES,
  positions: SEED_POSITIONS,
  closedTrades: SEED_CLOSED_TRADES,
  journal: SEED_JOURNAL,
  alerts: SEED_ALERTS,
  rules: SEED_RULES,
  providers: SEED_PROVIDERS,
  loggedBreaches: [] as string[],
  botState: "Paused" as BotState,
  lastHeartbeat: SEED_NOW_MS,
  dataEpoch: SEED_NOW_MS,
});

export const useDesk = create<DeskState>()(
  persist(
    (set, get) => ({
      hydrated: false,
      ...seedState(),

      theme: "dark",
      selectedAccountId: SEED_ACCOUNTS[0].id,
      selectedSymbol: "XAUUSD",
      timeframe: "5m",
      activeStrategyId: SEED_STRATEGIES[0].id,
      workspaceTab: "live",
      scopeKind: "global",
      scopeTargetAccount: SEED_ACCOUNTS[0].id,
      scopeTargetSymbol: "XAUUSD",
      scopeTargetStrategy: SEED_STRATEGIES[0].id,
      rightPanelOpen: true,

      setTheme: (theme) => set({ theme }),
      selectAccount: (selectedAccountId) => set({ selectedAccountId, scopeTargetAccount: selectedAccountId }),
      selectSymbol: (selectedSymbol) => set({ selectedSymbol }),
      setTimeframe: (timeframe) => set({ timeframe }),
      setWorkspaceTab: (workspaceTab) => set({ workspaceTab }),
      setActiveStrategy: (activeStrategyId) => set({ activeStrategyId, scopeTargetStrategy: activeStrategyId }),
      setScope: (patch) => set(patch),
      toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),

      upsertAccount: (account) =>
        set((s) => {
          const exists = s.accounts.some((a) => a.id === account.id);
          return {
            accounts: exists
              ? s.accounts.map((a) => (a.id === account.id ? account : a))
              : [...s.accounts, account],
          };
        }),

      removeAccount: (id) =>
        set((s) => {
          const next = s.accounts.filter((a) => a.id !== id);
          const overrides = { ...s.overrides };
          delete overrides[scopeKey("account", id)];
          return {
            accounts: next,
            overrides,
            positions: s.positions.filter((p) => p.accountId !== id),
            alerts: s.alerts.filter((a) => a.accountId !== id),
            selectedAccountId:
              s.selectedAccountId === id ? (next[0]?.id ?? "") : s.selectedAccountId,
            scopeTargetAccount:
              s.scopeTargetAccount === id ? (next[0]?.id ?? "") : s.scopeTargetAccount,
          };
        }),

      toggleAccount: (id, enabled) =>
        set((s) => ({
          accounts: s.accounts.map((a) => (a.id === id ? { ...a, enabled } : a)),
        })),

      setAccountCompliance: (id, compliance) =>
        set((s) => ({
          accounts: s.accounts.map((a) => (a.id === id ? { ...a, compliance } : a)),
        })),

      setAutomationEnabled: (id, automationEnabled) =>
        set((s) => ({
          accounts: s.accounts.map((a) => (a.id === id ? { ...a, automationEnabled } : a)),
        })),

      upsertRule: (rule) =>
        set((s) => {
          const exists = s.rules.some((r) => r.id === rule.id);
          return {
            rules: exists ? s.rules.map((r) => (r.id === rule.id ? rule : r)) : [...s.rules, rule],
          };
        }),

      // Locked rules are safety properties of this build and are never toggled.
      toggleRule: (id, enabled) =>
        set((s) => ({
          rules: s.rules.map((r) => (r.id === id && !r.locked ? { ...r, enabled } : r)),
        })),

      setRuleValue: (id, patch) =>
        set((s) => ({
          rules: s.rules.map((r) => (r.id === id && !r.locked ? { ...r, ...patch } : r)),
        })),

      removeRule: (id) =>
        set((s) => ({ rules: s.rules.filter((r) => r.id !== id || r.locked) })),

      resetRules: () => set({ rules: SEED_RULES }),

      setPlatformPolicy: (providerId, platform, automation) =>
        set((s) => ({
          providers: s.providers.map((p) =>
            p.id === providerId
              ? {
                  ...p,
                  platforms: {
                    ...p.platforms,
                    [platform]: {
                      ...p.platforms[platform],
                      automation,
                      userOverridden: true,
                      updatedAt: new Date().toISOString(),
                    },
                  },
                }
              : p,
          ),
        })),

      upsertStrategy: (strategy) =>
        set((s) => {
          const exists = s.strategies.some((x) => x.id === strategy.id);
          return {
            strategies: exists
              ? s.strategies.map((x) => (x.id === strategy.id ? strategy : x))
              : [...s.strategies, strategy],
          };
        }),

      duplicateStrategy: (id) =>
        set((s) => {
          const source = s.strategies.find((x) => x.id === id);
          if (!source) return s;
          const copy: StrategyProfile = {
            ...source,
            id: newId("str"),
            name: `${source.name} (copy)`,
            preset: "Custom",
            updatedAt: new Date().toISOString(),
          };
          return { strategies: [...s.strategies, copy], activeStrategyId: copy.id };
        }),

      renameStrategy: (id, name) =>
        set((s) => ({
          strategies: s.strategies.map((x) =>
            x.id === id ? { ...x, name, updatedAt: new Date().toISOString() } : x,
          ),
        })),

      removeStrategy: (id) =>
        set((s) => {
          const next = s.strategies.filter((x) => x.id !== id);
          const overrides = { ...s.overrides };
          delete overrides[scopeKey("strategy", id)];
          return {
            strategies: next,
            overrides,
            activeStrategyId: s.activeStrategyId === id ? (next[0]?.id ?? "") : s.activeStrategyId,
            scopeTargetStrategy:
              s.scopeTargetStrategy === id ? (next[0]?.id ?? "") : s.scopeTargetStrategy,
          };
        }),

      setDefaults: (patch) => set((s) => ({ defaults: { ...s.defaults, ...patch } })),

      setOverride: (kind, key, patch) =>
        set((s) => {
          const k = scopeKey(kind, key);
          if (kind === "global") return { defaults: { ...s.defaults, ...patch } };
          return { overrides: { ...s.overrides, [k]: { ...(s.overrides[k] ?? {}), ...patch } } };
        }),

      clearOverrideField: (kind, key, field) =>
        set((s) => {
          if (kind === "global") return s;
          const k = scopeKey(kind, key);
          const current = { ...(s.overrides[k] ?? {}) };
          delete current[field];
          const overrides = { ...s.overrides };
          if (Object.keys(current).length === 0) delete overrides[k];
          else overrides[k] = current;
          return { overrides };
        }),

      clearScope: (kind, key) =>
        set((s) => {
          if (kind === "global") return s;
          const overrides = { ...s.overrides };
          delete overrides[scopeKey(kind, key)];
          return { overrides };
        }),

      closePosition: (id) =>
        set((s) => {
          const p = s.positions.find((x) => x.id === id);
          if (!p) return s;
          const dir = p.direction === "long" ? 1 : -1;
          const pips = ((p.currentPrice - p.entryPrice) / p.pipSize) * dir;
          const pnl = Number((pips * p.pipValue * p.lots).toFixed(2));
          const closed: ClosedTrade = {
            id: newId("ct"),
            ticket: p.ticket,
            accountId: p.accountId,
            symbol: p.symbol,
            direction: p.direction,
            lots: p.lots,
            entryPrice: p.entryPrice,
            exitPrice: p.currentPrice,
            openedAt: p.openedAt,
            closedAt: new Date().toISOString(),
            pnl,
            rMultiple: Number((pips / 35).toFixed(2)),
            strategyId: p.strategyId,
            exitReason: "Manual close",
          };
          return {
            positions: s.positions.filter((x) => x.id !== id),
            closedTrades: [closed, ...s.closedTrades],
            journal: [
              makeEvent(
                "order.filled",
                pnl >= 0 ? "success" : "warning",
                `Simulated position ${p.ticket} on ${p.symbol} closed manually for ${pnl >= 0 ? "a gain" : "a loss"}.`,
                { ticket: p.ticket, exit: p.currentPrice, pnl, simulated: true },
                p.accountId,
                p.symbol,
              ),
              ...s.journal,
            ],
          };
        }),

      closeAllPositions: (accountId) =>
        set((s) => {
          const target = s.positions.filter((p) => !accountId || p.accountId === accountId);
          if (target.length === 0) return s;
          const now = new Date().toISOString();
          const closed: ClosedTrade[] = target
            .filter((p) => p.status !== "Pending")
            .map((p) => {
              const dir = p.direction === "long" ? 1 : -1;
              const pips = ((p.currentPrice - p.entryPrice) / p.pipSize) * dir;
              return {
                id: newId("ct"),
                ticket: p.ticket,
                accountId: p.accountId,
                symbol: p.symbol,
                direction: p.direction,
                lots: p.lots,
                entryPrice: p.entryPrice,
                exitPrice: p.currentPrice,
                openedAt: p.openedAt,
                closedAt: now,
                pnl: Number((pips * p.pipValue * p.lots).toFixed(2)),
                rMultiple: Number((pips / 35).toFixed(2)),
                strategyId: p.strategyId,
                exitReason: "Manual close" as const,
              };
            });
          const ids = new Set(target.map((p) => p.id));
          return {
            positions: s.positions.filter((p) => !ids.has(p.id)),
            closedTrades: [...closed, ...s.closedTrades],
            journal: [
              makeEvent(
                "bot.emergency-stop",
                "warning",
                `All simulated positions closed${accountId ? " for the selected account" : ""} (${target.length} ticket(s)).`,
                { tickets: target.length, simulated: true },
                accountId ?? null,
                null,
              ),
              ...s.journal,
            ],
          };
        }),

      modifyPosition: (id, patch) =>
        set((s) => ({
          positions: s.positions.map((p) => (p.id === id ? { ...p, ...patch } : p)),
          journal: [
            makeEvent(
              "stop.moved",
              "info",
              `Simulated ticket ${s.positions.find((p) => p.id === id)?.ticket ?? id} was modified by the operator.`,
              { ...patch, simulated: true },
              s.positions.find((p) => p.id === id)?.accountId ?? null,
              s.positions.find((p) => p.id === id)?.symbol ?? null,
            ),
            ...s.journal,
          ],
        })),

      /** Nudges simulated prices and account equity; drives the live feel of the desk. */
      tickPrices: (now) =>
        set((s) => {
          if (s.positions.length === 0) {
            return { lastHeartbeat: now };
          }
          const positions = s.positions.map((p) => {
            const drift = (Math.random() - 0.5) * p.pipSize * 2.4;
            const next = Number((p.currentPrice + drift).toFixed(6));
            return { ...p, currentPrice: next };
          });
          const accounts = s.accounts.map((a) => {
            if (a.status === "Disconnected" || !a.enabled) return a;
            const openPnl = positions
              .filter((p) => p.accountId === a.id && p.status !== "Pending")
              .reduce((sum, p) => {
                const dir = p.direction === "long" ? 1 : -1;
                return sum + ((p.currentPrice - p.entryPrice) / p.pipSize) * dir * p.pipValue * p.lots;
              }, 0);
            return {
              ...a,
              equity: Number((a.balance + openPnl).toFixed(2)),
              lastUpdate: a.status === "Connected" ? new Date(now).toISOString() : a.lastUpdate,
            };
          });
          return { positions, accounts, lastHeartbeat: now };
        }),

      setBotState: (state, note) =>
        set((s) => {
          const typeMap: Record<BotState, JournalEventType> = {
            Running: "bot.start",
            Paused: "bot.pause",
            Stopped: "bot.stop",
            Error: "connection.error",
          };
          return {
            botState: state,
            journal: [
              makeEvent(
                typeMap[state],
                state === "Running" ? "success" : state === "Error" ? "error" : "warning",
                note ?? `Bot state changed to ${state} (paper trading).`,
                { state, realExecution: false },
                s.selectedAccountId,
                null,
              ),
              ...s.journal,
            ],
          };
        }),

      logEvent: (type, severity, message, details = {}, accountId = null, symbol = null, compliance) =>
        set((s) => ({
          journal: [
            makeEvent(type, severity, message, details, accountId, symbol, compliance),
            ...s.journal,
          ],
        })),

      acknowledgeAlert: (id) =>
        set((s) => ({
          alerts: s.alerts.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)),
        })),

      syncComplianceBreaches: (accountId, active, context) =>
        set((s) => {
          const prefix = `${accountId}:`;
          const activeKeys = active.map((b) => `${prefix}${b.ruleKey}`);
          const previous = s.loggedBreaches.filter((k) => k.startsWith(prefix));

          // Nothing appeared and nothing cleared — leave the store untouched so
          // this never causes a render.
          const unchanged =
            previous.length === activeKeys.length &&
            [...previous].sort().join("|") === [...activeKeys].sort().join("|");
          if (unchanged) return s;

          const fresh = active.filter((b) => !s.loggedBreaches.includes(`${prefix}${b.ruleKey}`));
          const events = fresh.map((b) =>
            makeEvent(
              "compliance.rule-breach",
              b.blocking ? "error" : "warning",
              `Simulated activity on ${context.accountLabel} breached "${b.name}" — ${b.detail}`,
              {
                rule: b.name,
                ruleKey: b.ruleKey,
                observed: b.evidence ?? "",
                blocking: b.blocking,
                simulated: true,
              },
              accountId,
              null,
              {
                providerId: context.providerId,
                phase: context.phase,
                status: context.status,
                ruleKey: b.ruleKey,
              },
            ),
          );

          return {
            loggedBreaches: [
              ...s.loggedBreaches.filter((k) => !k.startsWith(prefix)),
              ...activeKeys,
            ],
            journal: events.length ? [...events, ...s.journal] : s.journal,
          };
        }),

      resetDemoData: () => {
        set({ ...seedState() });
        get().rebaseTimestamps(Date.now());
      },

      rebaseTimestamps: (target) =>
        set((s) => {
          const delta = target - s.dataEpoch;
          if (Math.abs(delta) < 60_000) return s;
          return {
            dataEpoch: target,
            lastHeartbeat: target,
            accounts: s.accounts.map((a) => ({ ...a, lastUpdate: shift(a.lastUpdate, delta) })),
            strategies: s.strategies.map((x) => ({ ...x, updatedAt: shift(x.updatedAt, delta) })),
            positions: s.positions.map((p) => ({ ...p, openedAt: shift(p.openedAt, delta) })),
            closedTrades: s.closedTrades.map((t) => ({
              ...t,
              openedAt: shift(t.openedAt, delta),
              closedAt: shift(t.closedAt, delta),
            })),
            journal: s.journal.map((e) => ({ ...e, timestamp: shift(e.timestamp, delta) })),
            alerts: s.alerts.map((a) => ({ ...a, timestamp: shift(a.timestamp, delta) })),
          };
        }),
    }),
    {
      name: "sentinel-trade-desk",
      // Bump when the seeded data model changes so stale local state is dropped.
      version: 6,
      storage: createJSONStorage(() => localStorage),
      // The server render and the first client render both use the seed state.
      // Persisted settings are merged in after mount (see DeskProvider), which
      // keeps hydration deterministic.
      skipHydration: true,
      partialize: (s) => {
        const { hydrated: _hydrated, ...rest } = s;
        void _hydrated;
        return rest;
      },
    },
  ),
);

/** Called once on mount to merge locally persisted UI settings into the store. */
export async function hydrateDesk(): Promise<void> {
  await useDesk.persist.rehydrate();
  useDesk.getState().rebaseTimestamps(Date.now());
  useDesk.setState({ hydrated: true });
}

function makeEvent(
  type: JournalEventType,
  severity: Severity,
  message: string,
  details: JournalEvent["details"],
  accountId: string | null,
  symbol: string | null,
  compliance?: JournalEvent["compliance"],
): JournalEvent {
  return {
    id: newId("jr"),
    timestamp: new Date().toISOString(),
    accountId,
    symbol,
    type,
    severity,
    message,
    details,
    compliance,
  };
}
