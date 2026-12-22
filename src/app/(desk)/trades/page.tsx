"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import type { SimulatedPosition } from "@/lib/types";
import { type FeedState, useDesk } from "@/lib/store/useDesk";
import { useNow } from "@/lib/store/clock";
import { unrealizedPnl } from "@/lib/metrics";
import { duration, price, signedMoney, timeAgo } from "@/lib/format";
import { refusalText } from "@/lib/strategy/decision";
import { symbolMeta } from "@/lib/mock/symbols";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody } from "@/components/ui/Card";
import { Badge, SimulatedTag } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState, InlineNote } from "@/components/ui/Misc";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { NumberField, SegmentedControl, SelectField } from "@/components/ui/Field";

/**
 * How this one position's price is being produced, right now.
 *
 * Not the same question as the desk-wide feed badge. A live feed does not
 * price every symbol - the account behind it offers what its regulatory
 * division offers - so on the same screen one position can be marked against
 * the market while the one below it has not moved since the feed came up.
 *
 * `held` is the state worth naming. Those positions are not being simulated
 * forward and they are not being marked either: they are standing still, which
 * on a price column is indistinguishable from a quiet market.
 */
type Marking = "feed" | "held" | "simulated";

function markingOf(feed: FeedState, p: SimulatedPosition): Marking {
  // The desk's own verdict first: a quote can arrive and still be unusable.
  if (p.unmanaged) return "held";
  if (feed.status === "simulated") return "simulated";
  if (feed.status === "live" && feed.quotes[p.symbol]) return "feed";
  return "held";
}

/** Shown only where a price is standing still, because only that misleads. */
function HeldTag({ feed, position: p }: { feed: FeedState; position: SimulatedPosition }) {
  const now = useNow();
  if (markingOf(feed, p) !== "held") return null;
  const since = p.unmanaged?.since ?? p.markedAt;
  const age = since === undefined ? null : timeAgo(new Date(since).toISOString(), now);
  return (
    <Badge
      tone="warn"
      className="ml-1.5 align-middle"
      title={
        `Last valid price${age ? `, from ${age}` : ""}. Not a current one. ` +
        (p.unmanaged ? `Reason: ${refusalText(p.unmanaged.reason)}. ` : "") +
        "Its stop and targets are not being checked."
      }
    >
      Held{age ? ` ${age}` : ""}
    </Badge>
  );
}

/** The footer line under the table and the card grid. */
function feedFootnote(feed: FeedState): string {
  if (feed.status === "stale") {
    return "The price feed stopped answering. Every price shown is held at its last known value, not simulated forward. No ticket exists at any broker.";
  }
  if (feed.status === "live") {
    const source = feed.source ?? "the feed";
    if (feed.unsupported.length === 0) {
      return `Prices come from ${source}. Each position shows the side it would close at. No ticket exists at any broker.`;
    }
    return `Prices come from ${source}, which does not price ${feed.unsupported.join(", ")} on this account. Those positions are held still rather than simulated forward, and each is tagged Held. No ticket exists at any broker.`;
  }
  return "Prices move on a local simulation loop. No ticket exists at any broker.";
}

type View = "table" | "cards";

/**
 * The view, defaulting to whichever one the screen can actually show.
 *
 * The table has twelve columns. On a phone that is a sideways scroll on the
 * screen least able to afford one, while the cards view exists and fits — so
 * the default was wrong on a phone rather than merely tight.
 *
 * It tracks the viewport only until the operator picks a view themselves.
 * After that it stays picked: someone who deliberately chose the table on a
 * phone, to read a column the cards leave out, should not have it taken back
 * off them by a rotation or an on-screen keyboard changing the width.
 *
 * Both renders start on "table" so the server and the first client render
 * agree; the switch happens in the effect afterwards.
 */
function useTradeView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>("table");
  const chosen = useRef(false);

  useEffect(() => {
    // 767px is one below Tailwind's md, the width the table's own layout
    // already treats as the boundary.
    const mq = window.matchMedia("(max-width: 767px)");
    const apply = () => {
      if (chosen.current) return;
      setView(mq.matches ? "cards" : "table");
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  return [
    view,
    (v) => {
      chosen.current = true;
      setView(v);
    },
  ];
}

export default function TradesPage() {
  const now = useNow();
  const accounts = useDesk((s) => s.accounts);
  const positions = useDesk((s) => s.positions);
  const closePosition = useDesk((s) => s.closePosition);
  const modifyPosition = useDesk((s) => s.modifyPosition);
  const selectedAccountId = useDesk((s) => s.selectedAccountId);
  const feed = useDesk((s) => s.feed);

  const [view, setView] = useTradeView();
  const [accountFilter, setAccountFilter] = useState<string>(selectedAccountId);
  const [symbolFilter, setSymbolFilter] = useState("all");
  const [directionFilter, setDirectionFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [closeTarget, setCloseTarget] = useState<SimulatedPosition | null>(null);
  const [modifyTarget, setModifyTarget] = useState<SimulatedPosition | null>(null);

  const symbols = useMemo(() => [...new Set(positions.map((p) => p.symbol))].sort(), [positions]);

  const rows = useMemo(
    () =>
      positions.filter(
        (p) =>
          (accountFilter === "all" || p.accountId === accountFilter) &&
          (symbolFilter === "all" || p.symbol === symbolFilter) &&
          (directionFilter === "all" || p.direction === directionFilter) &&
          (statusFilter === "all" || p.status === statusFilter),
      ),
    [positions, accountFilter, symbolFilter, directionFilter, statusFilter],
  );

  const totalPnl = rows.reduce((s, p) => s + unrealizedPnl(p), 0);
  const accountLabel = (id: string) => accounts.find((a) => a.id === id)?.label ?? id;

  return (
    <div className="pb-4">
      <PageHeader
        title="Trades"
        description="Open and pending orders across your accounts. Stops and targets can be moved from here."
        meta={
          <>
            <Badge tone="paper">Simulated orders</Badge>
            <Badge tone="neutral">{rows.length} shown</Badge>
            <span className={cn("tabular text-[11.5px] font-semibold", totalPnl >= 0 ? "text-long" : "text-short")}>
              {signedMoney(totalPnl)} unrealized
            </span>
          </>
        }
        actions={
          <SegmentedControl<View>
            value={view}
            onChange={setView}
            size="sm"
            options={[
              { value: "table", label: "Table" },
              { value: "cards", label: "Cards" },
            ]}
          />
        }
      />

      <Card className="mb-4">
        <CardBody className="grid gap-3 py-3 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField
            label="Account"
            value={accountFilter}
            onValueChange={setAccountFilter}
            options={[{ value: "all", label: "All accounts" }, ...accounts.map((a) => ({ value: a.id, label: a.label }))]}
          />
          <SelectField
            label="Symbol"
            value={symbolFilter}
            onValueChange={setSymbolFilter}
            options={[{ value: "all", label: "All symbols" }, ...symbols.map((s) => ({ value: s, label: s }))]}
          />
          <SelectField
            label="Direction"
            value={directionFilter}
            onValueChange={setDirectionFilter}
            options={[
              { value: "all", label: "Both directions" },
              { value: "long", label: "Long" },
              { value: "short", label: "Short" },
            ]}
          />
          <SelectField
            label="Status"
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={[
              { value: "all", label: "All statuses" },
              { value: "Open", label: "Open" },
              { value: "Partially Closed", label: "Partially closed" },
              { value: "Pending", label: "Pending" },
            ]}
          />
        </CardBody>
      </Card>

      {rows.length === 0 ? (
        <EmptyState
          title="No simulated orders match these filters"
          message="Change the filters above, or start the bot from the Live Overview to generate simulated activity."
          action={
            <Button
              onClick={() => {
                setAccountFilter("all");
                setSymbolFilter("all");
                setDirectionFilter("all");
                setStatusFilter("all");
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : view === "table" ? (
        <TradesTable
          rows={rows}
          now={now}
          feed={feed}
          accountLabel={accountLabel}
          onClose={setCloseTarget}
          onModify={setModifyTarget}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {rows.map((p) => (
            <TradeCard
              key={p.id}
              position={p}
              now={now}
              feed={feed}
              accountLabel={accountLabel(p.accountId)}
              onClose={() => setCloseTarget(p)}
              onModify={() => setModifyTarget(p)}
            />
          ))}
          <p className="col-span-full flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-4 py-2 text-[10.5px] text-subtle">
            <SimulatedTag /> {feedFootnote(feed)}
          </p>
        </div>
      )}

      <ConfirmDialog
        open={!!closeTarget}
        onClose={() => setCloseTarget(null)}
        onConfirm={() => closeTarget && closePosition(closeTarget.id)}
        title="Close this simulated position?"
        description={
          closeTarget
            ? `Ticket ${closeTarget.ticket} — ${closeTarget.direction === "long" ? "Buy" : "Sell"} ${closeTarget.lots} lots of ${closeTarget.symbol} will be closed at the current simulated price.`
            : ""
        }
        confirmLabel="Close position"
        details={
          closeTarget
            ? closeTarget.unmanaged
              ? `It has no usable price now, so it will stay open unless one arrives first. At its last valid price the result was ${signedMoney(unrealizedPnl(closeTarget))}. Nothing is sent to a broker.`
              : `Simulated result: ${signedMoney(unrealizedPnl(closeTarget))}. Nothing is sent to a broker.`
            : undefined
        }
      />

      <ModifyDialog
        position={modifyTarget}
        onClose={() => setModifyTarget(null)}
        onSave={(patch) => modifyTarget && modifyPosition(modifyTarget.id, patch)}
      />
    </div>
  );
}

function TradesTable({
  rows,
  now,
  feed,
  accountLabel,
  onClose,
  onModify,
}: {
  rows: SimulatedPosition[];
  now: number;
  feed: FeedState;
  accountLabel: (id: string) => string;
  onClose: (p: SimulatedPosition) => void;
  onModify: (p: SimulatedPosition) => void;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[72rem] text-left">
          <thead>
            <tr className="border-b border-line bg-surface-2 text-[11.5px] font-medium text-subtle">
              <th className="px-4 py-2.5 font-semibold">Account</th>
              <th className="px-3 py-2.5 font-semibold">Symbol</th>
              <th className="px-3 py-2.5 font-semibold">Direction</th>
              <th className="px-3 py-2.5 text-right font-semibold">Size</th>
              <th className="px-3 py-2.5 text-right font-semibold">Entry</th>
              <th className="px-3 py-2.5 text-right font-semibold">Current</th>
              <th className="px-3 py-2.5 text-right font-semibold">Stop loss</th>
              <th className="px-3 py-2.5 font-semibold">Take profits</th>
              <th className="px-3 py-2.5 text-right font-semibold">Unrealized</th>
              <th className="px-3 py-2.5 text-right font-semibold">Age</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const pnl = unrealizedPnl(p);
              const digits = symbolMeta(p.symbol).digits > 3 ? 4 : 2;
              return (
                <tr key={p.id} className="border-b border-line/70 text-[12px] last:border-0 hover:bg-surface-2/60">
                  <td className="px-4 py-2.5">
                    <span className="block truncate text-fg">{accountLabel(p.accountId)}</span>
                    <span className="tabular block text-[10px] text-subtle">#{p.ticket}</span>
                  </td>
                  <td className="px-3 py-2.5 font-medium text-fg">{p.symbol}</td>
                  <td className="px-3 py-2.5">
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                        p.direction === "long" ? "bg-long-soft text-long" : "bg-short-soft text-short",
                      )}
                    >
                      {p.direction === "long" ? "Buy" : "Sell"}
                    </span>
                  </td>
                  <td className="tabular px-3 py-2.5 text-right text-fg">{p.lots.toFixed(2)}</td>
                  <td className="tabular px-3 py-2.5 text-right text-muted">{price(p.entryPrice, digits)}</td>
                  <td className="tabular px-3 py-2.5 text-right text-fg">
                    {price(p.currentPrice, digits)}
                    <HeldTag feed={feed} position={p} />
                  </td>
                  <td className="tabular px-3 py-2.5 text-right text-short">
                    {p.stopLoss === null ? "—" : price(p.stopLoss, digits)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="flex flex-wrap gap-1">
                      {p.takeProfits.map((t) => (
                        <span
                          key={t.label}
                          className={cn(
                            "tabular rounded px-1 py-px text-[10px]",
                            t.hit ? "bg-long-soft text-long line-through" : "bg-surface-3 text-muted",
                          )}
                          title={`${t.label} closes ${t.closePercent}%`}
                        >
                          {t.label} {price(t.price, digits)}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className={cn("tabular px-3 py-2.5 text-right font-semibold", pnl >= 0 ? "text-long" : "text-short")}>
                    {p.status === "Pending" ? "—" : signedMoney(pnl)}
                  </td>
                  <td className="tabular px-3 py-2.5 text-right text-muted">{duration(p.openedAt, now)}</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={p.status === "Pending" ? "neutral" : p.status === "Partially Closed" ? "warn" : "accent"}>
                      {p.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1.5">
                      <Button size="sm" onClick={() => onModify(p)}>
                        Modify
                      </Button>
                      <Button size="sm" variant="danger-quiet" onClick={() => onClose(p)}>
                        Close
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="flex items-center gap-2 border-t border-line bg-surface-2 px-4 py-2 text-[10.5px] text-subtle">
        <SimulatedTag /> {feedFootnote(feed)}
      </p>
    </Card>
  );
}

function TradeCard({
  position: p,
  now,
  feed,
  accountLabel,
  onClose,
  onModify,
}: {
  position: SimulatedPosition;
  now: number;
  feed: FeedState;
  accountLabel: string;
  onClose: () => void;
  onModify: () => void;
}) {
  const pnl = unrealizedPnl(p);
  const digits = symbolMeta(p.symbol).digits > 3 ? 4 : 2;
  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                p.direction === "long" ? "bg-long-soft text-long" : "bg-short-soft text-short",
              )}
            >
              {p.direction === "long" ? "Buy" : "Sell"}
            </span>
            {p.symbol}
          </p>
          <p className="tabular mt-0.5 text-[10.5px] text-subtle">
            {accountLabel}, #{p.ticket}, {p.orderType}
          </p>
        </div>
        <Badge tone={p.status === "Pending" ? "neutral" : p.status === "Partially Closed" ? "warn" : "accent"}>
          {p.status}
        </Badge>
      </div>

      <div className="grid grid-cols-3 gap-3 px-4 py-3">
        <Cell label="Size" value={`${p.lots.toFixed(2)} lots`} />
        <Cell label="Entry" value={price(p.entryPrice, digits)} />
        <Cell
          label="Current"
          value={
            <>
              {price(p.currentPrice, digits)}
              <HeldTag feed={feed} position={p} />
            </>
          }
        />
        <Cell label="Stop loss" value={p.stopLoss === null ? "—" : price(p.stopLoss, digits)} tone="short" />
        <Cell label="Age" value={duration(p.openedAt, now)} />
        <Cell
          label="Unrealized"
          value={p.status === "Pending" ? "—" : signedMoney(pnl)}
          tone={pnl >= 0 ? "long" : "short"}
        />
      </div>

      <div className="border-t border-line px-4 py-2.5">
        <p className="mb-1.5 text-[11.5px] font-medium text-subtle">
          Take profits
        </p>
        <div className="flex flex-wrap gap-1">
          {p.takeProfits.map((t) => (
            <span
              key={t.label}
              className={cn(
                "tabular rounded px-1.5 py-0.5 text-[10.5px]",
                t.hit ? "bg-long-soft text-long line-through" : "bg-surface-3 text-muted",
              )}
            >
              {t.label} {price(t.price, digits)}, {t.closePercent}%
            </span>
          ))}
        </div>
      </div>

      <div className="mt-auto flex gap-2 border-t border-line px-4 py-3">
        <Button size="sm" block onClick={onModify}>
          Modify
        </Button>
        <Button size="sm" block variant="danger-quiet" onClick={onClose}>
          Close
        </Button>
      </div>
    </Card>
  );
}

function Cell({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: ReactNode;
  tone?: "neutral" | "long" | "short";
}) {
  return (
    <div className="min-w-0">
      <p className="text-[11.5px] font-medium text-subtle">{label}</p>
      <p
        className={cn(
          "tabular mt-0.5 truncate text-[12.5px] font-semibold",
          tone === "long" ? "text-long" : tone === "short" ? "text-short" : "text-fg",
        )}
      >
        {value}
      </p>
    </div>
  );
}

function ModifyDialog({
  position,
  onClose,
  onSave,
}: {
  position: SimulatedPosition | null;
  onClose: () => void;
  onSave: (patch: { stopLoss?: number; lots?: number }) => void;
}) {
  const [stopLoss, setStopLoss] = useState(0);
  const [lots, setLots] = useState(0);
  const [confirming, setConfirming] = useState(false);

  const open = !!position;
  const digits = position ? (symbolMeta(position.symbol).digits > 3 ? 4 : 2) : 2;

  useEffect(() => {
    if (!position) return;
    setStopLoss(position.stopLoss ?? position.entryPrice);
    setLots(position.lots);
    setConfirming(false);
  }, [position]);

  const invalidStop =
    !!position &&
    ((position.direction === "long" && stopLoss >= position.currentPrice) ||
      (position.direction === "short" && stopLoss <= position.currentPrice));

  const reset = () => {
    setStopLoss(0);
    setLots(0);
    setConfirming(false);
    onClose();
  };

  return (
    <>
      <Modal
        open={open && !confirming}
        onClose={reset}
        width="sm"
        title="Modify simulated position"
        description={
          position
            ? `Ticket ${position.ticket} — ${position.symbol}, ${position.unmanaged ? "last valid price" : "currently"} ${price(position.currentPrice, digits)}.`
            : ""
        }
        footer={
          <>
            <Button onClick={reset}>Cancel</Button>
            <Button variant="primary" disabled={invalidStop} onClick={() => setConfirming(true)}>
              Review change
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <NumberField
            label="Stop loss"
            value={stopLoss}
            onValueChange={setStopLoss}
            step={Math.pow(10, -digits)}
            error={invalidStop ? "The stop must sit on the losing side of the current price." : undefined}
          />
          <NumberField
            label="Size"
            value={lots}
            onValueChange={setLots}
            min={0.01}
            max={position?.lots}
            step={0.01}
            suffix="lots"
            hint="Reducing size simulates a partial close."
          />
          <InlineNote tone="paper">
            Modifying a position here only changes local simulated state.
          </InlineNote>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          onSave({ stopLoss, lots });
          reset();
        }}
        title="Apply this modification?"
        description={
          position
            ? `Stop loss ${price(position.stopLoss ?? 0, digits)} → ${price(stopLoss, digits)}, size ${position.lots.toFixed(2)} → ${lots.toFixed(2)} lots.`
            : ""
        }
        confirmLabel="Apply change"
        tone="warn"
        details="Recorded in the journal as an operator modification. Simulated only."
      />
    </>
  );
}
