"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type CandlestickData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { cn } from "@/lib/cn";
import type { Candle, ChartMarker, SimulatedPosition } from "@/lib/types";
import { symbolMeta } from "@/lib/mock/symbols";

/**
 * The desk's price chart, on TradingView's Lightweight Charts.
 *
 * Lightweight Charts rather than Advanced Charts deliberately: Advanced Charts
 * is licensed to companies for public web projects and explicitly not for
 * personal use, which is what this desk is. Lightweight Charts is plain Apache
 * 2.0 with no such condition, and unlike the hosted widget it takes our own
 * data, so the position lines and markers below still belong to this desk.
 */

export interface ChartOverlay {
  /** Volume-weighted average entry of the open positions on this symbol. */
  averageEntry: number | null;
  stopLoss: number | null;
  takeProfits: Array<{ label: string; price: number }>;
  positions: SimulatedPosition[];
}

/**
 * Colours are read from the stylesheet rather than written twice.
 *
 * The chart draws to a canvas, so it cannot use the `var(--token)` references
 * the rest of the interface does — it needs resolved values. Reading the
 * computed values keeps one definition in globals.css as the source of truth,
 * so a palette change reaches the chart without anyone remembering to.
 */
interface Tokens {
  surface: string;
  line: string;
  muted: string;
  subtle: string;
  long: string;
  short: string;
  accent: string;
}

function readTokens(): Tokens {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    surface: token("--surface"),
    line: token("--border"),
    muted: token("--fg-muted"),
    subtle: token("--fg-subtle"),
    long: token("--long"),
    short: token("--short"),
    accent: token("--accent"),
  };
}

const seconds = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp;

export function PriceChart({
  candles,
  markers,
  symbol,
  overlay,
  height = 340,
}: {
  candles: Candle[];
  markers: ChartMarker[];
  symbol: string;
  overlay: ChartOverlay;
  height?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const markersPlugin = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const priceLines = useRef<IPriceLine[]>([]);

  /**
   * Resolved palette, tracked by watching the attribute itself rather than the
   * store that sets it.
   *
   * Subscribing to the store read the WRONG palette: React runs a child's
   * effects before its parent's, so this component re-read the tokens before
   * AppShell had put the new `data-theme` on <html>, and the canvas kept the
   * previous theme's colours. Observing the attribute reacts to the change
   * whenever it actually lands, whoever makes it — including the inline script
   * that sets the theme before React hydrates.
   */
  const [tokens, setTokens] = useState<Tokens | null>(null);
  const [hovered, setHovered] = useState<Candle | null>(null);
  const meta = symbolMeta(symbol);
  const decimals = meta.digits > 3 ? 4 : 2;

  useEffect(() => {
    const update = () => setTokens(readTokens());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  // Create once. Everything after this applies options to the live instance
  // rather than rebuilding, so switching symbol or theme does not flash.
  useEffect(() => {
    if (!container.current) return;
    const instance = createChart(container.current, {
      autoSize: true,
      // Kept on. Apache 2.0 only asks for the NOTICE line, so this is a
      // courtesy rather than an obligation — one line to drop if it crowds.
      layout: { attributionLogo: true },
      crosshair: { mode: CrosshairMode.Normal },
    });
    const candleSeries = instance.addSeries(CandlestickSeries);
    chart.current = instance;
    series.current = candleSeries;
    markersPlugin.current = createSeriesMarkers(candleSeries);

    return () => {
      instance.remove();
      chart.current = null;
      series.current = null;
      markersPlugin.current = null;
      priceLines.current = [];
    };
  }, []);

  // Theme. Re-read on every change of the store's theme, which is what sets
  // `data-theme` on <html> and therefore what the token values depend on.
  useEffect(() => {
    if (!chart.current || !series.current || !tokens) return;
    const t = tokens;
    chart.current.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: t.surface },
        textColor: t.subtle,
        fontFamily: "var(--font-mono), ui-monospace, monospace",
        fontSize: 10,
        attributionLogo: true,
      },
      grid: {
        vertLines: { color: t.line, style: LineStyle.Dotted },
        horzLines: { color: t.line, style: LineStyle.Dotted },
      },
      rightPriceScale: { borderColor: t.line },
      timeScale: { borderColor: t.line, timeVisible: true, secondsVisible: false },
      crosshair: {
        vertLine: { color: t.subtle, labelBackgroundColor: t.muted },
        horzLine: { color: t.subtle, labelBackgroundColor: t.muted },
      },
    });
    series.current.applyOptions({
      upColor: t.long,
      downColor: t.short,
      borderUpColor: t.long,
      borderDownColor: t.short,
      wickUpColor: t.long,
      wickDownColor: t.short,
    });
  }, [tokens]);

  // Bars. `setData` replaces the series wholesale, which is correct here: a
  // symbol or timeframe change brings an entirely different series, and a
  // refresh brings a corrected tail rather than only new bars.
  useEffect(() => {
    if (!series.current || !chart.current) return;
    series.current.applyOptions({
      priceFormat: { type: "price", precision: decimals, minMove: 1 / 10 ** decimals },
    });
    const data: CandlestickData<UTCTimestamp>[] = candles.map((c) => ({
      time: seconds(c.time),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
    }));
    series.current.setData(data);
    chart.current.timeScale().fitContent();
  }, [candles, decimals]);

  // Simulated trade markers. A live series carries none — see the adapter.
  useEffect(() => {
    if (!markersPlugin.current || !tokens) return;
    const t = tokens;
    // Shapes only, no `text`. Lightweight Charts draws marker text directly on
    // the chart, and with four markers per simulated trade the labels collide
    // into an unreadable stack over the bars they describe. The legend under
    // the chart carries the key instead, as it did before.
    const mapped: SeriesMarker<Time>[] = markers.map((m) => {
      const time = seconds(m.time);
      if (m.kind === "entry") {
        const long = m.direction === "long";
        return {
          time,
          position: long ? "belowBar" : "aboveBar",
          shape: long ? "arrowUp" : "arrowDown",
          color: long ? t.long : t.short,
        };
      }
      if (m.kind === "exit") {
        return { time, position: "aboveBar", shape: "square", color: t.muted };
      }
      return {
        time,
        position: "inBar",
        shape: "circle",
        color: m.kind === "stop" ? t.short : t.long,
      };
    });
    markersPlugin.current.setMarkers(mapped);
  }, [markers, tokens]);

  // Stop, take-profits and average entry for the open simulated positions.
  // Torn down and rebuilt together, so a closed position's line cannot linger.
  useEffect(() => {
    const target = series.current;
    if (!target || !tokens) return;
    const t = tokens;

    for (const line of priceLines.current) target.removePriceLine(line);
    priceLines.current = [];

    const add = (price: number, color: string, title: string, solid = false) => {
      priceLines.current.push(
        target.createPriceLine({
          price,
          color,
          title,
          lineWidth: 1,
          lineStyle: solid ? LineStyle.Solid : LineStyle.Dashed,
          axisLabelVisible: true,
        }),
      );
    };

    if (overlay.stopLoss !== null) add(overlay.stopLoss, t.short, "SL");
    for (const tp of overlay.takeProfits) add(tp.price, t.long, tp.label);
    if (overlay.averageEntry !== null) add(overlay.averageEntry, t.accent, "AVG", true);
  }, [overlay, tokens]);

  // The OHLC readout. The built-in crosshair gives the lines and the axis
  // labels; this gives the four figures a scalper actually reads off a bar.
  useEffect(() => {
    const instance = chart.current;
    if (!instance) return;
    const byTime = new Map<number, Candle>(candles.map((c) => [seconds(c.time), c]));
    const handler = (param: { time?: Time }) => {
      const time = param.time;
      setHovered(typeof time === "number" ? (byTime.get(time) ?? null) : null);
    };
    instance.subscribeCrosshairMove(handler);
    return () => instance.unsubscribeCrosshairMove(handler);
  }, [candles]);

  if (candles.length === 0) {
    return (
      <div
        style={{ height }}
        className="flex items-center justify-center text-[12px] text-subtle"
      >
        No chart data for this symbol.
      </div>
    );
  }

  const read = hovered ?? candles[candles.length - 1];

  return (
    <div className="relative w-full">
      <div
        ref={container}
        style={{ height }}
        className="w-full"
        role="img"
        aria-label={`${symbol} price chart${markers.length ? ` with ${markers.length} simulated trade markers` : ""}`}
      />
      {/*
        Pinned rather than following the cursor: at this size a floating box
        covers the bars it is describing, and the eye finds a fixed readout
        faster than one that moves.
      */}
      <div className="tabular pointer-events-none absolute left-2 top-2 z-10 flex gap-2 rounded-md border border-line bg-surface/90 px-2 py-1 text-[10.5px] backdrop-blur">
        {(
          [
            ["O", read.open],
            ["H", read.high],
            ["L", read.low],
          ] as const
        ).map(([key, value]) => (
          <span key={key}>
            <span className="text-subtle">{key}</span>{" "}
            <span className="text-fg">{value.toFixed(decimals)}</span>
          </span>
        ))}
        <span>
          <span className="text-subtle">C</span>{" "}
          <span className={cn(read.close >= read.open ? "text-long" : "text-short")}>
            {read.close.toFixed(decimals)}
          </span>
        </span>
      </div>
    </div>
  );
}
