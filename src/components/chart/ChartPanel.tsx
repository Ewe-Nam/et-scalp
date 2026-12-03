"use client";

import { useEffect, useMemo, useState } from "react";
import { useDesk } from "@/lib/store/useDesk";
import { useAccountPositions } from "@/lib/store/selectors";
import { getChartAdapter, simulatedSeries, type ChartSeries } from "@/lib/chart/adapter";
import { SYMBOLS, symbolMeta } from "@/lib/mock/symbols";
import type { Timeframe } from "@/lib/types";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge, SimulatedTag } from "@/components/ui/Badge";
import { SegmentedControl, SelectField } from "@/components/ui/Field";
import { PlaceholderChart, type ChartOverlay } from "./PlaceholderChart";

const adapter = getChartAdapter();

/**
 * How often to ask for fresh bars, matched to the route's cache lifetime so a
 * poll returns new data rather than re-serving the copy it just cached.
 */
const REFRESH_MS: Record<Timeframe, number> = {
  "1m": 30_000,
  "5m": 90_000,
  "15m": 240_000,
};

export function ChartPanel() {
  const symbol = useDesk((s) => s.selectedSymbol);
  const setSymbol = useDesk((s) => s.selectSymbol);
  const timeframe = useDesk((s) => s.timeframe);
  const setTimeframe = useDesk((s) => s.setTimeframe);
  const account = useDesk((s) => s.accounts.find((a) => a.id === s.selectedAccountId));
  const positions = useAccountPositions();

  /**
   * Seeded first, then replaced if real bars arrive. Rendering the simulated
   * series immediately keeps the server and first client render identical and
   * avoids an empty panel while the request is in flight — and it is labelled
   * simulated throughout, so an unresolved fetch never reads as market data.
   */
  const [series, setSeries] = useState<ChartSeries>(() =>
    simulatedSeries({ symbol, timeframe }),
  );

  useEffect(() => {
    let cancelled = false;

    // A reply that arrives after the operator has moved on is discarded, so a
    // slow response for gold can never paint itself onto the euro chart.
    const load = async () => {
      const next = await adapter.getSeries({ symbol, timeframe });
      if (!cancelled) setSeries(next);
    };

    void load();
    const id = window.setInterval(() => void load(), REFRESH_MS[timeframe]);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [symbol, timeframe]);

  const overlay: ChartOverlay = useMemo(() => {
    const onSymbol = positions.filter((p) => p.symbol === symbol && p.status !== "Pending");
    const totalLots = onSymbol.reduce((s, p) => s + p.lots, 0);
    const averageEntry = totalLots
      ? onSymbol.reduce((s, p) => s + p.entryPrice * p.lots, 0) / totalLots
      : null;
    const stops = onSymbol.map((p) => p.stopLoss).filter((v): v is number => v !== null);
    return {
      averageEntry,
      stopLoss: stops.length ? stops.reduce((a, b) => a + b, 0) / stops.length : null,
      takeProfits: onSymbol[0]?.takeProfits.slice(0, 2).map((t) => ({ label: t.label, price: t.price })) ?? [],
      positions: onSymbol,
    };
  }, [positions, symbol]);

  const brokerSymbol = account?.symbolMap.find((m) => m.canonical === symbol)?.brokerSymbol;
  const meta = symbolMeta(symbol);
  const isLive = series.source === "live";

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {symbol}
            <span className="text-[11px] font-normal text-subtle">{meta.display}</span>
            {brokerSymbol && brokerSymbol !== symbol ? (
              <Badge tone="neutral">maps to {brokerSymbol}</Badge>
            ) : null}
          </span>
        }
        subtitle={series.sourceLabel}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SelectField
              className="min-w-[8.5rem]"
              label="Chart symbol"
              hideLabel
              value={symbol}
              onValueChange={setSymbol}
              options={SYMBOLS.map((s) => ({ value: s.canonical, label: s.canonical }))}
            />
            <SegmentedControl<Timeframe>
              size="sm"
              value={timeframe}
              onChange={setTimeframe}
              options={[
                { value: "1m", label: "1m" },
                { value: "5m", label: "5m" },
                { value: "15m", label: "15m" },
              ]}
            />
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2 px-4 py-2 sm:px-5">
        {/*
          Driven by the series, not by which adapter is installed: with a feed
          configured, one symbol can be live while another falls back, and the
          badge has to tell the operator which one they are looking at.
        */}
        <Badge tone={isLive ? "info" : "paper"} uppercase>
          {isLive ? "Market data" : "Paper data"}
        </Badge>
        <span className="text-[10.5px] text-subtle">
          Source: <span className="text-muted">{isLive ? adapter.label : "Simulated feed"}</span>
        </span>
        <span className="hidden text-[10.5px] text-subtle sm:inline">
          {isLive ? (
            <>
              <span aria-hidden className="mr-2 inline-block h-2.5 w-px translate-y-px bg-line-strong" />
              Bars are market prices, every position and fill on the desk is simulated
            </>
          ) : (
            <>
              <span aria-hidden className="mr-2 inline-block h-2.5 w-px translate-y-px bg-line-strong" />
              Markers below are simulated fills, not executed orders
            </>
          )}
        </span>
      </div>

      <div className="px-2 pt-2 sm:px-3">
        <PlaceholderChart
          candles={series.candles}
          markers={series.markers}
          symbol={symbol}
          overlay={overlay}
        />
      </div>

      <Legend hasPosition={overlay.positions.length > 0} hasMarkers={series.markers.length > 0} />
    </Card>
  );
}

function Legend({ hasPosition, hasMarkers }: { hasPosition: boolean; hasMarkers: boolean }) {
  const markerItems: Array<{ swatch: React.ReactNode; label: string }> = [
    {
      swatch: <span className="h-0 w-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-[var(--long)]" />,
      label: "Simulated buy entry",
    },
    {
      swatch: <span className="h-0 w-0 border-x-[4px] border-t-[7px] border-x-transparent border-t-[var(--short)]" />,
      label: "Simulated sell entry",
    },
    {
      swatch: <span className="h-2 w-2 rounded-[2px] border border-[var(--fg-muted)] bg-surface" />,
      label: "Simulated exit",
    },
  ];
  const overlayItems: Array<{ swatch: React.ReactNode; label: string }> = [
    {
      swatch: <span className="block h-0 w-4 border-t-2 border-dashed border-[var(--short)]" />,
      label: "Stop loss",
    },
    {
      swatch: <span className="block h-0 w-4 border-t-2 border-dashed border-[var(--long)]" />,
      label: "Take profit",
    },
    {
      swatch: <span className="block h-0 w-4 border-t-2 border-[var(--accent)]" />,
      label: hasPosition ? "Average entry (open position)" : "Average entry — no open position",
    },
  ];
  // The marker keys only appear when markers are drawn. A live series carries
  // none, and a legend for absent symbols is noise.
  const items = hasMarkers ? [...markerItems, ...overlayItems] : overlayItems;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line px-4 py-2.5 sm:px-5">
      <SimulatedTag />
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5 text-[10.5px] text-muted">
          {i.swatch}
          {i.label}
        </span>
      ))}
    </div>
  );
}
