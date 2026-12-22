"use client";

import { useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import type {
  Direction,
  ProfilePreset,
  SessionName,
  StrategyKind,
  StrategyProfile,
  Timeframe,
} from "@/lib/types";
import { newId, useDesk, type FeedState } from "@/lib/store/useDesk";
import { SYMBOLS, symbolMeta } from "@/lib/mock/symbols";
import { STRATEGY_LABEL, dateTime } from "@/lib/format";
import { Card, CardBody, CardHeader, SectionLabel } from "@/components/ui/Card";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge, SimulatedTag } from "@/components/ui/Badge";
import {
  CheckboxPill,
  NumberField,
  SegmentedControl,
  SelectField,
  TextField,
  Toggle,
} from "@/components/ui/Field";
import { InlineNote } from "@/components/ui/Misc";
import type {
  StrategyAssignment,
  StrategyAssignmentConfig,
} from "@/lib/strategy/assignment";
import { duplicateFingerprints } from "@/lib/strategy/assignments-view";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { CopyIcon, EditIcon, PlusIcon, TrashIcon } from "@/components/shell/Icons";

const KIND_BLURB: Record<StrategyKind, { summary: string; detail: string }> = {
  "momentum-pullback": {
    summary: "Enters with the prevailing move after a shallow retracement.",
    detail: "Needs a clear trend leg, then a pullback that holds above the prior structure.",
  },
  "mean-reversion": {
    summary: "Fades stretched moves back toward a short-term average.",
    detail: "Works on range conditions; the volatility filter keeps it out of trend expansions.",
  },
  breakout: {
    summary: "Takes range breaks and retests once volatility expands.",
    detail: "Most sensitive to spread and slippage, so the spread limit matters more here.",
  },
};

const SESSIONS: SessionName[] = ["Sydney", "Tokyo", "London", "New York"];

/**
 * The narrowest spread limit that still lets these symbols trade.
 *
 * The presets below are written in FX-shaped numbers - 14 points, 28 points -
 * which is right for EURUSD and nonsense for gold, and the preset does not
 * know which the profile trades. Applied flatly to a gold profile, Balanced
 * caps the spread at 28 against a market quoting 40-46, so every signal is
 * generated and then thrown away. The operator sees a strategy that produces
 * nothing and no reason given.
 *
 * So a preset sets its own number or this floor, whichever is wider. The
 * margin over the typical spread leaves room for ordinary widening without
 * waving through a genuinely bad market. For FX the floor lands below the
 * preset and nothing changes; for gold and the indices it takes over.
 */
function spreadFloorFor(symbols: string[]): number {
  const widest = symbols.reduce((w, s) => Math.max(w, symbolMeta(s).typicalSpreadPoints), 0);
  return Math.round(widest * 1.25);
}

const PRESETS: Record<Exclude<ProfilePreset, "Custom">, Partial<StrategyProfile>> = {
  Conservative: {
    trendFilter: true,
    volatilityFilter: true,
    spreadLimitPoints: 14,
    cooldownSeconds: 600,
    newsBlackout: true,
    entrySensitivity: 3,
    timeframe: "15m",
  },
  Balanced: {
    trendFilter: true,
    volatilityFilter: true,
    spreadLimitPoints: 28,
    cooldownSeconds: 240,
    newsBlackout: true,
    entrySensitivity: 5,
    timeframe: "5m",
  },
};

/**
 * Says where the spread this limit is compared against comes from.
 *
 * It used to say "the simulated spread" in every case, which stopped being
 * true once a feed was wired in: the number deciding whether a signal is taken
 * was the broker's, and the field explaining that number named a simulation.
 * Of all the labels to leave stale, this is the one an operator reads while
 * deciding what to set.
 */
function spreadHint(feed: FeedState): string {
  const base = "Signals are skipped when the spread is wider.";
  switch (feed.status) {
    case "live":
      return `${base} Spreads come from ${feed.source ?? "the price feed"}.`;
    case "stale":
      return `${base} The feed is not responding, so its last spreads stand.`;
    case "simulated":
      return `${base} No feed is configured, so spreads are modelled.`;
  }
}

export function StrategyWorkspace() {
  const strategies = useDesk((s) => s.strategies);
  const activeId = useDesk((s) => s.activeStrategyId);
  const setActiveStrategy = useDesk((s) => s.setActiveStrategy);
  const upsertStrategy = useDesk((s) => s.upsertStrategy);
  const duplicateStrategy = useDesk((s) => s.duplicateStrategy);
  const renameStrategy = useDesk((s) => s.renameStrategy);
  const removeStrategy = useDesk((s) => s.removeStrategy);
  const accounts = useDesk((s) => s.accounts);
  const feed = useDesk((s) => s.feed);
  const logEvent = useDesk((s) => s.logEvent);
  const providers = useDesk((s) => s.providers);
  const assignments = useDesk((s) => s.assignments);
  const assignAccount = useDesk((s) => s.assignAccount);
  const unassignAccount = useDesk((s) => s.unassignAccount);
  const setAssignmentConfig = useDesk((s) => s.setAssignmentConfig);
  const setAssignmentEnabled = useDesk((s) => s.setAssignmentEnabled);

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [newSymbol, setNewSymbol] = useState("GBPUSD");

  const strategy = strategies.find((s) => s.id === activeId);

  // This strategy's assignments, and which of them a same-provider duplicate
  // fingerprint has been raised against. Both derived here rather than in the
  // panel, so the checkbox list and the panels agree.
  const all = assignments ?? [];
  const mine = all.filter((a) => a.strategyId === strategy?.id);
  const duplicateIds = new Set(
    duplicateFingerprints(all, accounts, providers).flatMap((g) => g.assignmentIds),
  );

  if (!strategy) {
    // A profile binds to accounts by id, and the entry gate only considers an
    // account the profile names. Created before there is an account to name,
    // it binds to nothing and can never trade - silently, since a profile with
    // an empty account list looks no different from a configured one. So the
    // order is stated rather than left to be discovered.
    const noAccounts = accounts.length === 0;
    return (
      <Card>
        <CardBody>
          <p className="text-[12.5px] text-muted">
            {noAccounts ? (
              <>
                No accounts yet. A strategy trades on the accounts it names, so add
                a simulated account on the{" "}
                <Link href="/accounts" className="font-medium text-accent hover:underline">
                  Accounts page
                </Link>{" "}
                first, then create a profile here.
              </>
            ) : (
              <>
                No strategy profile selected.{" "}
                <button
                  type="button"
                  className="font-medium text-accent hover:underline"
                  onClick={() => {
                    const created = blankProfile(accounts[0]?.id);
                    upsertStrategy(created);
                    setActiveStrategy(created.id);
                  }}
                >
                  Create one
                </button>
                .
              </>
            )}
          </p>
        </CardBody>
      </Card>
    );
  }

  const patch = (p: Partial<StrategyProfile>, markCustom = true) =>
    upsertStrategy({
      ...strategy,
      ...p,
      preset: markCustom && p.preset === undefined ? "Custom" : (p.preset ?? strategy.preset),
      updatedAt: new Date().toISOString(),
    });

  const applyPreset = (preset: ProfilePreset) => {
    if (preset === "Custom") {
      patch({ preset: "Custom" }, false);
      return;
    }
    const base = PRESETS[preset];
    patch(
      {
        ...base,
        // The preset's own figure, unless the symbols this profile trades
        // need a wider one. See spreadFloorFor.
        spreadLimitPoints: Math.max(
          base.spreadLimitPoints ?? 0,
          spreadFloorFor(strategy.symbols),
        ),
        preset,
      },
      false,
    );
    logEvent(
      "config.changed",
      "info",
      `Strategy profile "${strategy.name}" switched to the ${preset} preset.`,
      { preset, strategyId: strategy.id },
      null,
    );
  };

  const toggleSymbol = (symbol: string, on: boolean) =>
    patch({
      symbols: on
        ? [...new Set([...strategy.symbols, symbol])]
        : strategy.symbols.filter((s) => s !== symbol),
    });

  return (
    <div className="space-y-4">
      {/* Profile bar */}
      <Card>
        <div className="flex flex-wrap items-end gap-3 px-4 py-3.5 sm:px-5">
          <SelectField
            className="min-w-[14rem] flex-1"
            label="Strategy profile"
            value={strategy.id}
            onValueChange={setActiveStrategy}
            options={strategies.map((s) => ({ value: s.id, label: s.name }))}
          />
          <div className="flex flex-col gap-1">
            <span className="text-[11.5px] font-medium text-muted">Preset</span>
            <SegmentedControl<ProfilePreset>
              value={strategy.preset}
              onChange={applyPreset}
              options={[
                { value: "Conservative", label: "Conservative" },
                { value: "Balanced", label: "Balanced" },
                { value: "Custom", label: "Custom" },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              icon={<EditIcon className="h-3.5 w-3.5" />}
              onClick={() => {
                setRenameValue(strategy.name);
                setRenameOpen(true);
              }}
            >
              Rename
            </Button>
            <Button
              size="sm"
              icon={<CopyIcon className="h-3.5 w-3.5" />}
              onClick={() => duplicateStrategy(strategy.id)}
            >
              Duplicate
            </Button>
            <Button
              size="sm"
              icon={<PlusIcon className="h-3.5 w-3.5" />}
              onClick={() => {
                const created = blankProfile(accounts[0]?.id);
                upsertStrategy(created);
                setActiveStrategy(created.id);
              }}
            >
              New
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<TrashIcon className="h-3.5 w-3.5" />}
              disabled={strategies.length <= 1}
              onClick={() => setDeleteOpen(true)}
            >
              Delete
            </Button>
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2 text-[10.5px] text-subtle sm:px-5">
          <SimulatedTag />
          Saved locally, last change {dateTime(strategy.updatedAt)}
        </p>
      </Card>

      {/* Strategy kind */}
      <Card>
        <CardHeader
          title="Strategy"
          subtitle="Choose the signal engine this profile runs. Each one is simulated against mock price action."
        />
        <CardBody>
          <div className="grid gap-3 md:grid-cols-3">
            {(Object.keys(STRATEGY_LABEL) as StrategyKind[]).map((kind) => {
              const active = strategy.kind === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => patch({ kind })}
                  aria-pressed={active}
                  className={cn(
                    "flex flex-col gap-2 rounded-xl border p-3.5 text-left transition",
                    active
                      ? "border-accent/50 bg-accent-soft/60 ring-1 ring-accent/20"
                      : "border-line bg-surface-2 hover:border-line-strong",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={cn("text-[13px] font-semibold", active ? "text-accent" : "text-fg")}>
                      {STRATEGY_LABEL[kind]}
                    </span>
                    <span
                      className={cn(
                        "flex h-4 w-4 items-center justify-center rounded-full border",
                        active ? "border-accent bg-accent" : "border-line-strong",
                      )}
                    >
                      {active ? <span className="h-1.5 w-1.5 rounded-full bg-accent-fg" /> : null}
                    </span>
                  </div>
                  <p className="text-[11.5px] leading-snug text-muted">{KIND_BLURB[kind].summary}</p>
                  <p className="text-[10.5px] leading-snug text-subtle">{KIND_BLURB[kind].detail}</p>
                </button>
              );
            })}
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* Scope */}
        <Card>
          <CardHeader title="Scope" subtitle="Which accounts and instruments this profile may trade." />
          <CardBody className="space-y-4">
            <div>
              <SectionLabel className="mb-2">Accounts</SectionLabel>
              <div className="flex flex-wrap gap-1.5">
                {accounts.map((a) => {
                  const assignment = mine.find((x) => x.accountId === a.id);
                  const legacy = !assignment && strategy.accountIds.includes(a.id);
                  return (
                    <CheckboxPill
                      key={a.id}
                      label={`${a.label}${a.enabled ? "" : " (disabled)"}${legacy ? " · legacy" : ""}`}
                      checked={Boolean(assignment) || legacy}
                      onCheckedChange={(on) => {
                        if (!on) {
                          if (assignment) unassignAccount(assignment.id);
                          else patch({ accountIds: strategy.accountIds.filter((x) => x !== a.id) });
                          return;
                        }
                        assignAccount(strategy.id, a.id);
                      }}
                    />
                  );
                })}
              </div>
              {strategy.accountIds.length === 0 && mine.length === 0 ? (
                <p className="mt-2 text-[11px] text-short">
                  Select at least one account for this profile.
                </p>
              ) : null}

              <AssignmentPanels
                strategy={strategy}
                assignments={mine}
                accounts={accounts}
                duplicates={duplicateIds}
                onConfig={setAssignmentConfig}
                onEnabled={setAssignmentEnabled}
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <SectionLabel>Watchlist</SectionLabel>
                <div className="flex items-center gap-1.5">
                  <select
                    value={newSymbol}
                    onChange={(e) => setNewSymbol(e.target.value)}
                    aria-label="Symbol to add"
                    className="rounded-md border border-line bg-surface-2 px-2 py-1 text-[11.5px] text-fg"
                  >
                    {SYMBOLS.filter((s) => !strategy.symbols.includes(s.canonical)).map((s) => (
                      <option key={s.canonical} value={s.canonical}>
                        {s.canonical}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    icon={<PlusIcon className="h-3.5 w-3.5" />}
                    disabled={strategy.symbols.includes(newSymbol)}
                    onClick={() => toggleSymbol(newSymbol, true)}
                  >
                    Add
                  </Button>
                </div>
              </div>
              <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                {strategy.symbols.length === 0 ? (
                  <li className="px-3 py-4 text-center text-[11.5px] text-subtle">
                    No symbols in this watchlist yet.
                  </li>
                ) : (
                  strategy.symbols.map((sym) => {
                    const meta = symbolMeta(sym);
                    return (
                      <li key={sym} className="flex items-center gap-3 bg-surface-2 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] font-medium text-fg">{sym}</p>
                          <p className="truncate text-[10.5px] text-subtle">
                            {meta.display}, typical spread {meta.typicalSpreadPoints} pts
                          </p>
                        </div>
                        <Badge tone="neutral">{meta.category}</Badge>
                        <IconButton label={`Remove ${sym}`} onClick={() => toggleSymbol(sym, false)}>
                          <TrashIcon className="h-3.5 w-3.5" />
                        </IconButton>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          </CardBody>
        </Card>

        {/* Entry conditions */}
        <Card>
          <CardHeader title="Entry conditions" subtitle="Direction, timeframe and the filters applied before a signal is accepted." />
          <CardBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <span className="text-[11.5px] font-medium text-muted">Direction</span>
                <SegmentedControl<Direction>
                  value={strategy.direction}
                  onChange={(direction) => patch({ direction })}
                  options={[
                    { value: "long", label: "Long only" },
                    { value: "short", label: "Short only" },
                    { value: "both", label: "Both" },
                  ]}
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[11.5px] font-medium text-muted">Timeframe</span>
                <SegmentedControl<Timeframe>
                  value={strategy.timeframe}
                  onChange={(timeframe) => patch({ timeframe })}
                  options={[
                    { value: "1m", label: "1m" },
                    { value: "5m", label: "5m" },
                    { value: "15m", label: "15m" },
                  ]}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField
                label="Spread limit"
                value={strategy.spreadLimitPoints}
                onValueChange={(spreadLimitPoints) => patch({ spreadLimitPoints })}
                min={1}
                max={500}
                suffix="pts"
                hint={spreadHint(feed)}
                error={strategy.spreadLimitPoints <= 0 ? "Must be greater than zero." : undefined}
              />
              <NumberField
                label="Cooldown between entries"
                value={strategy.cooldownSeconds}
                onValueChange={(cooldownSeconds) => patch({ cooldownSeconds })}
                min={0}
                max={7200}
                step={30}
                suffix="sec"
                hint="Minimum gap between two entries on this account, whichever symbol they are on."
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11.5px] font-medium text-muted">Entry sensitivity</span>
                <span className="tabular text-[11.5px] font-semibold text-fg">
                  {strategy.entrySensitivity} / 10
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={strategy.entrySensitivity}
                onChange={(e) => patch({ entrySensitivity: Number(e.target.value) })}
                aria-label="Entry sensitivity"
                className="w-full accent-[var(--accent)]"
              />
              <div className="mt-0.5 flex justify-between text-[10px] text-subtle">
                <span>Selective — fewer signals</span>
                <span>Permissive — more signals</span>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <Toggle
                checked={strategy.trendFilter}
                onCheckedChange={(trendFilter) => patch({ trendFilter })}
                label="Trend filter"
                description="Only take signals aligned with the higher-timeframe trend."
              />
              <Toggle
                checked={strategy.volatilityFilter}
                onCheckedChange={(volatilityFilter) => patch({ volatilityFilter })}
                label="Volatility filter"
                description="Skip signals when range expansion is outside normal bounds."
              />
              <Toggle
                className="sm:col-span-2"
                checked={strategy.newsBlackout}
                onCheckedChange={(newsBlackout) => patch({ newsBlackout })}
                label="News blackout"
                description="Pause new entries around scheduled high-impact events. No event source is connected yet, so while this is on the desk takes no automated entries."
              />
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Sessions */}
      <Card>
        <CardHeader title="Trading sessions" subtitle="When this profile is allowed to look for entries." />
        <CardBody className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {SESSIONS.map((s) => (
              <CheckboxPill
                key={s}
                label={s}
                checked={strategy.sessions.includes(s)}
                onCheckedChange={(on) =>
                  patch({
                    sessions: on
                      ? [...new Set([...strategy.sessions, s])]
                      : strategy.sessions.filter((x) => x !== s),
                  })
                }
              />
            ))}
          </div>

          <Toggle
            checked={strategy.customWindow.enabled}
            onCheckedChange={(enabled) =>
              patch({ customWindow: { ...strategy.customWindow, enabled } })
            }
            label="Custom time window"
            description="Restrict entries to a specific window, in addition to the sessions above. Times are UTC."
          />

          {strategy.customWindow.enabled ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:max-w-md">
              <TimeInput
                label="Window start"
                value={strategy.customWindow.start}
                onChange={(start) => patch({ customWindow: { ...strategy.customWindow, start } })}
              />
              <TimeInput
                label="Window end"
                value={strategy.customWindow.end}
                onChange={(end) => patch({ customWindow: { ...strategy.customWindow, end } })}
              />
            </div>
          ) : null}

          {strategy.sessions.length === 0 && !strategy.customWindow.enabled ? (
            <InlineNote tone="warn">
              No session or custom window is selected, so this profile would never look for an entry.
            </InlineNote>
          ) : null}
        </CardBody>
      </Card>

      <Modal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="Rename strategy profile"
        width="sm"
        footer={
          <>
            <Button onClick={() => setRenameOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!renameValue.trim()}
              onClick={() => {
                renameStrategy(strategy.id, renameValue.trim());
                setRenameOpen(false);
              }}
            >
              Save name
            </Button>
          </>
        }
      >
        <TextField label="Profile name" value={renameValue} onValueChange={setRenameValue} />
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => removeStrategy(strategy.id)}
        title="Delete this strategy profile?"
        description={`"${strategy.name}" and any risk overrides scoped to it will be removed.`}
        confirmLabel="Delete profile"
      />
    </div>
  );
}

function TimeInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11.5px] font-medium text-muted">{label}</span>
      <input
        type="time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="tabular w-full rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[12.5px] text-fg focus:border-accent focus:outline-2 focus:outline-accent/30"
      />
    </label>
  );
}

function blankProfile(accountId?: string): StrategyProfile {
  return {
    id: newId("str"),
    name: "New profile",
    preset: "Balanced",
    kind: "momentum-pullback",
    accountIds: accountId ? [accountId] : [],
    symbols: ["XAUUSD"],
    direction: "both",
    timeframe: "5m",
    sessions: ["London", "New York"],
    customWindow: { enabled: false, start: "08:00", end: "17:00" },
    trendFilter: true,
    volatilityFilter: true,
    // Set from the symbol this profile ships trading, not from a flat number.
    // A new profile trades gold, and gold does not quote at the Balanced
    // preset's 28: it runs 40-46 on a live feed. Left at 28 the profile would
    // reject every entry it generated and read as a bot that never trades -
    // exactly how the seeded gold strategy behaved until its spread tier was
    // raised. A profile that cannot trade its own default symbol is not a
    // starting point.
    spreadLimitPoints: spreadFloorFor(["XAUUSD"]),
    cooldownSeconds: 240,
    newsBlackout: true,
    entrySensitivity: 5,
    updatedAt: new Date().toISOString(),
  };
}


/* ------------------------------------------------ assignment panels (A3) */

/**
 * One configuration panel per assigned account.
 *
 * Each panel edits **that assignment's own configuration**, never the parent
 * strategy's and never another assignment's: `setAssignmentConfig` deep-copies
 * before applying the patch, so there is no path by which editing one of these
 * reaches another.
 *
 * The fingerprint shown is the server's. An edit here does not recompute it in
 * the browser — hashing is asynchronous and the optimistic replay is not — so
 * it refreshes when the desk answers. That is why a panel shows "pending" for
 * an assignment the server has not stamped yet rather than showing a value the
 * browser guessed.
 *
 * A fingerprint is evidence that two configurations differ. It is not evidence
 * that a provider permits automation, and the copy here says so.
 */
function AssignmentPanels({
  strategy,
  assignments,
  accounts,
  duplicates,
  onConfig,
  onEnabled,
}: {
  strategy: StrategyProfile;
  assignments: StrategyAssignment[];
  accounts: { id: string; label: string }[];
  duplicates: Set<string>;
  onConfig: (id: string, patch: Partial<StrategyAssignmentConfig>) => void;
  onEnabled: (id: string, enabled: boolean) => void;
}) {
  const legacy = strategy.accountIds.filter(
    (id) => !assignments.some((a) => a.accountId === id),
  );

  if (assignments.length === 0 && legacy.length === 0) return null;

  return (
    <div className="mt-3 space-y-2">
      {legacy.length > 0 ? (
        <InlineNote>
          {legacy.length} account{legacy.length === 1 ? "" : "s"} on this profile{" "}
          {legacy.length === 1 ? "was" : "were"} assigned before per-assignment
          configuration existed. {legacy.length === 1 ? "It has" : "They have"} no
          configuration of its own and no fingerprint. Re-tick the account to give it one.
        </InlineNote>
      ) : null}

      {assignments.map((a) => {
        const account = accounts.find((x) => x.id === a.accountId);
        const duplicate = duplicates.has(a.id);
        const blocks = a.compliance.blocks;
        return (
          <div key={a.id} className="rounded-md border border-hair p-2.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SectionLabel>{account?.label ?? a.accountId}</SectionLabel>
                {duplicate ? <Badge tone="warn">Duplicate configuration</Badge> : null}
                {blocks.includes("config-malformed") ? (
                  <Badge tone="short">Configuration invalid</Badge>
                ) : null}
              </div>
              <Toggle
                label="Enabled"
                checked={a.enabled}
                onCheckedChange={(on) => onEnabled(a.id, on)}
              />
            </div>

            {duplicate ? (
              <InlineNote>
                This configuration is identical to another assignment on an account of
                the same provider. That provider&apos;s terms, as recorded, require
                distinct configurations per account, so this assignment will not be used
                until the configurations differ. Changing a parameter below updates the
                fingerprint.
              </InlineNote>
            ) : null}

            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <NumberField
                label="Spread limit (points)"
                value={a.config.spreadLimitPoints}
                onValueChange={(v: number) => onConfig(a.id, { spreadLimitPoints: v })}
              />
              <NumberField
                label="Cooldown (seconds)"
                value={a.config.cooldownSeconds}
                onValueChange={(v: number) => onConfig(a.id, { cooldownSeconds: v })}
              />
              <NumberField
                label="Entry sensitivity (1–10)"
                value={a.config.entrySensitivity}
                onValueChange={(v: number) => onConfig(a.id, { entrySensitivity: v })}
              />
              <SelectField
                label="Direction"
                value={a.config.direction}
                onValueChange={(v: string) => onConfig(a.id, { direction: v as Direction })}
                options={[
                  { value: "both", label: "Both" },
                  { value: "long", label: "Long only" },
                  { value: "short", label: "Short only" },
                ]}
              />
            </div>

            <p className="mt-2 font-mono text-[10px] text-short break-all">
              {a.configFingerprint
                ? `fingerprint ${a.configFingerprint}`
                : "fingerprint pending — the desk stamps it when the change is saved"}
            </p>
          </div>
        );
      })}
    </div>
  );
}
