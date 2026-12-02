"use client";

import { useMemo, useState } from "react";
import type { BrokerAccount, ProviderPolicy } from "@/lib/types";
import { useDesk } from "@/lib/store/useDesk";
import { useNow } from "@/lib/store/clock";
import { money } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, SimulatedTag } from "@/components/ui/Badge";
import { EmptyState, InlineNote } from "@/components/ui/Misc";
import { ConfirmDialog } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/Field";
import { AccountCard } from "@/components/accounts/AccountCard";
import { AccountEditor } from "@/components/accounts/AccountEditor";
import { AccountDetailsDrawer } from "@/components/accounts/AccountDetailsDrawer";
import { AccountBadges } from "@/components/compliance/AccountBadges";
import { PlusIcon, ShieldIcon } from "@/components/shell/Icons";

type View = "cards" | "rows";

export default function AccountsPage() {
  const now = useNow(5000);
  const accounts = useDesk((s) => s.accounts);
  const selectedId = useDesk((s) => s.selectedAccountId);
  const selectAccount = useDesk((s) => s.selectAccount);
  const upsertAccount = useDesk((s) => s.upsertAccount);
  const removeAccount = useDesk((s) => s.removeAccount);
  const toggleAccount = useDesk((s) => s.toggleAccount);
  const logEvent = useDesk((s) => s.logEvent);

  const [view, setView] = useState<View>("cards");
  const [editing, setEditing] = useState<BrokerAccount | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<BrokerAccount | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const providers = useDesk((s) => s.providers);

  const totals = useMemo(
    () => ({
      connected: accounts.filter((a) => a.status === "Connected").length,
      enabled: accounts.filter((a) => a.enabled).length,
      review: accounts.filter((a) => a.compliance?.reviewState === "review-required").length,
      equity: accounts.reduce((s, a) => s + a.equity, 0),
    }),
    [accounts],
  );

  return (
    <div className="pb-4">
      <PageHeader
        title="Accounts"
        description="Broker connections used by the desk. All balances, equity and connection states on this page are simulated — no live account is reachable from this release."
        meta={
          <>
            <Badge tone="paper">All accounts simulated</Badge>
            <Badge tone={totals.connected ? "long" : "short"} dot>
              {totals.connected} connected
            </Badge>
            <Badge tone="neutral">{totals.enabled} enabled</Badge>
            {totals.review ? (
              <Badge tone="warn">{totals.review} awaiting compliance review</Badge>
            ) : null}
            <span className="tabular text-[11.5px] text-muted">
              Combined equity {money(totals.equity, "USD", 0)}
            </span>
          </>
        }
        actions={
          <>
            <SegmentedControl<View>
              value={view}
              onChange={setView}
              size="sm"
              options={[
                { value: "cards", label: "Cards" },
                { value: "rows", label: "Rows" },
              ]}
            />
            <Button
              variant="primary"
              icon={<PlusIcon className="h-4 w-4" />}
              onClick={() => {
                setEditing(null);
                setEditorOpen(true);
              }}
            >
              Add account
            </Button>
          </>
        }
      />

      <InlineNote tone="paper" className="mb-4" icon={<ShieldIcon className="mt-px h-3.5 w-3.5 shrink-0" />}>
        <strong className="font-semibold">No credentials are collected.</strong> The desk never asks
        for a broker password, investor password or API secret. When live connectivity arrives it
        will run through a secure local MT5 agent on your own machine, or a broker-hosted
        authorization flow — the dashboard will only ever hold a revocable token, never a password.
      </InlineNote>

      {accounts.length === 0 ? (
        <EmptyState
          title="No accounts yet"
          message="Add a simulated broker account to configure strategies, limits and paper trading."
          action={
            <Button variant="primary" onClick={() => setEditorOpen(true)} icon={<PlusIcon className="h-4 w-4" />}>
              Add your first account
            </Button>
          }
        />
      ) : view === "cards" ? (
        <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          {accounts.map((a) => (
            <AccountCard
              key={a.id}
              account={a}
              now={now}
              isSelected={a.id === selectedId}
              onSelect={() => selectAccount(a.id)}
              onEdit={() => {
                setEditing(a);
                setEditorOpen(true);
              }}
              onRemove={() => setRemoveTarget(a)}
              onDetails={() => setDetailsId(a.id)}
              onToggle={(enabled) => {
                toggleAccount(a.id, enabled);
                logEvent(
                  "config.changed",
                  enabled ? "info" : "warning",
                  `${a.label} was ${enabled ? "enabled" : "disabled"} for simulated activity.`,
                  { accountId: a.id, enabled },
                  a.id,
                );
              }}
            />
          ))}
        </div>
      ) : (
        <AccountRows
          accounts={accounts}
          selectedId={selectedId}
          onSelect={selectAccount}
          onEdit={(a) => {
            setEditing(a);
            setEditorOpen(true);
          }}
          onRemove={setRemoveTarget}
          onToggle={toggleAccount}
          onDetails={(a) => setDetailsId(a.id)}
          providers={providers}
        />
      )}

      <AccountDetailsDrawer
        open={!!detailsId}
        account={accounts.find((a) => a.id === detailsId) ?? null}
        now={now}
        onClose={() => setDetailsId(null)}
        onEdit={() => {
          const target = accounts.find((a) => a.id === detailsId) ?? null;
          setDetailsId(null);
          setEditing(target);
          setEditorOpen(true);
        }}
      />

      <AccountEditor
        open={editorOpen}
        initial={editing}
        onClose={() => setEditorOpen(false)}
        onSave={(account) => {
          upsertAccount(account);
          logEvent(
            "config.changed",
            "info",
            `${editing ? "Updated" : "Added"} simulated account ${account.label}.`,
            { broker: account.broker, platform: account.platform, mode: account.mode },
            account.id,
          );
        }}
      />

      <ConfirmDialog
        open={!!removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (!removeTarget) return;
          removeAccount(removeTarget.id);
          logEvent(
            "config.changed",
            "warning",
            `Removed simulated account ${removeTarget.label}.`,
            { accountId: removeTarget.id },
            null,
          );
        }}
        title="Remove this account?"
        description={`${removeTarget?.label ?? ""} will be removed from the desk, along with its risk overrides and simulated positions.`}
        confirmLabel="Remove account"
        details="This only affects local prototype data. Nothing is sent to a broker."
      />
    </div>
  );
}

function AccountRows({
  accounts,
  selectedId,
  onSelect,
  onEdit,
  onRemove,
  onToggle,
  onDetails,
  providers,
}: {
  accounts: BrokerAccount[];
  selectedId: string;
  onSelect: (id: string) => void;
  onEdit: (a: BrokerAccount) => void;
  onRemove: (a: BrokerAccount) => void;
  onToggle: (id: string, enabled: boolean) => void;
  onDetails: (a: BrokerAccount) => void;
  providers: ProviderPolicy[];
}) {
  const tone = { Connected: "long", Delayed: "warn", Disconnected: "short" } as const;
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] text-left">
          <thead>
            <tr className="border-b border-line bg-surface-2 text-[10.5px] uppercase tracking-[0.08em] text-subtle">
              <th className="px-4 py-2.5 font-semibold">Account</th>
              <th className="px-3 py-2.5 font-semibold">Platform</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5 font-semibold">Type</th>
              <th className="px-3 py-2.5 text-right font-semibold">Balance</th>
              <th className="px-3 py-2.5 text-right font-semibold">Equity</th>
              <th className="px-3 py-2.5 text-right font-semibold">Leverage</th>
              <th className="px-3 py-2.5 font-semibold">Mapping</th>
              <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr
                key={a.id}
                className={`border-b border-line/70 text-[12px] last:border-0 ${a.id === selectedId ? "bg-accent-soft/40" : ""}`}
              >
                <td className="px-4 py-2.5">
                  <p className="font-medium text-fg">{a.label}</p>
                  <p className="text-[10.5px] text-subtle">
                    {a.broker} · {a.server}
                  </p>
                </td>
                <td className="px-3 py-2.5 text-muted">{a.platform}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={tone[a.status]} dot>
                    {a.status}
                  </Badge>
                </td>
                <td className="px-3 py-2.5">
                  <span className="flex flex-wrap items-center gap-1">
                    <AccountBadges account={a} providers={providers} compact />
                  </span>
                </td>
                <td className="tabular px-3 py-2.5 text-right text-fg">{money(a.balance, a.currency, 0)}</td>
                <td className="tabular px-3 py-2.5 text-right text-fg">{money(a.equity, a.currency, 0)}</td>
                <td className="tabular px-3 py-2.5 text-right text-muted">1:{a.leverage}</td>
                <td className="px-3 py-2.5 text-[10.5px] text-muted">
                  {a.symbolMap.map((m) => `${m.canonical}→${m.brokerSymbol}`).join(", ")}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex items-center justify-end gap-1.5">
                    <Button size="sm" onClick={() => onToggle(a.id, !a.enabled)}>
                      {a.enabled ? "Disable" : "Enable"}
                    </Button>
                    <Button size="sm" onClick={() => onDetails(a)}>
                      Details
                    </Button>
                    <Button size="sm" onClick={() => onEdit(a)}>
                      Edit
                    </Button>
                    <Button size="sm" onClick={() => onSelect(a.id)} disabled={a.id === selectedId}>
                      Select
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onRemove(a)}>
                      Remove
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex items-center gap-2 border-t border-line bg-surface-2 px-4 py-2 text-[10.5px] text-subtle">
        <SimulatedTag /> Balances and connection states are mock values generated locally.
      </p>
    </div>
  );
}
