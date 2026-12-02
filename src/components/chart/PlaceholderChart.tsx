"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import type { Candle, ChartMarker, SimulatedPosition } from "@/lib/types";
import { symbolMeta } from "@/lib/mock/symbols";
import { useElementWidth } from "./useElementWidth";

const PAD = { top: 14, right: 58, bottom: 22, left: 8 };

export interface ChartOverlay {
  /** Volume-weighted average entry of the open positions on this symbol. */
  averageEntry: number | null;
  stopLoss: number | null;
  takeProfits: Array<{ label: string; price: number }>;
  positions: SimulatedPosition[];
}

export function PlaceholderChart({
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
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const meta = symbolMeta(symbol);

  const geom = useMemo(() => {
    const innerW = Math.max(120, width - PAD.left - PAD.right);
    const innerH = height - PAD.top - PAD.bottom;
    const prices = candles.flatMap((c) => [c.high, c.low]);
    const extra = [overlay.averageEntry, overlay.stopLoss, ...overlay.takeProfits.map((t) => t.price)].filter(
      (v): v is number => typeof v === "number" && Number.isFinite(v),
    );
    const all = [...prices, ...extra];
    const rawMin = Math.min(...all);
    const rawMax = Math.max(...all);
    const pad = (rawMax - rawMin) * 0.08 || rawMax * 0.001;
    const min = rawMin - pad;
    const max = rawMax + pad;
    const step = innerW / Math.max(1, candles.length);
    const x = (i: number) => PAD.left + i * step + step / 2;
    const y = (p: number) => PAD.top + ((max - p) / (max - min || 1)) * innerH;
    return { innerW, innerH, min, max, step, x, y };
  }, [candles, width, height, overlay]);

  if (candles.length === 0) {
    return (
      <div ref={ref} className="flex h-[340px] items-center justify-center text-[12px] text-subtle">
        No chart data for this symbol.
      </div>
    );
  }

  const bodyW = Math.max(1.5, Math.min(9, geom.step * 0.62));
  const ticks = 5;
  const last = candles[candles.length - 1];
  const hovered = hover !== null ? candles[hover] : null;

  return (
    <div ref={ref} className="relative w-full select-none">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`Simulated ${symbol} price chart with ${markers.length} simulated trade markers`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const i = Math.round((e.clientX - rect.left - PAD.left - geom.step / 2) / geom.step);
          setHover(i >= 0 && i < candles.length ? i : null);
        }}
      >
        {/* horizontal grid + price axis */}
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const price = geom.min + ((geom.max - geom.min) * i) / ticks;
          const y = geom.y(price);
          return (
            <g key={i}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y}
                y2={y}
                stroke="var(--border)"
                strokeOpacity={0.55}
                strokeDasharray="2 4"
              />
              <text
                x={width - PAD.right + 6}
                y={y + 3.5}
                fontSize={9.5}
                fill="var(--fg-subtle)"
                fontFamily="ui-monospace, monospace"
              >
                {price.toFixed(meta.digits > 3 ? 4 : 2)}
              </text>
            </g>
          );
        })}

        {/* time axis */}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const i = Math.min(candles.length - 1, Math.round(f * (candles.length - 1)));
          return (
            <text
              key={f}
              x={geom.x(i)}
              y={height - 6}
              fontSize={9.5}
              textAnchor="middle"
              fill="var(--fg-subtle)"
              fontFamily="ui-monospace, monospace"
            >
              {new Date(candles[i].time).toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </text>
          );
        })}

        {/* candles */}
        {candles.map((c, i) => {
          const up = c.close >= c.open;
          const color = up ? "var(--long)" : "var(--short)";
          const yO = geom.y(c.open);
          const yC = geom.y(c.close);
          const top = Math.min(yO, yC);
          const h = Math.max(1, Math.abs(yC - yO));
          return (
            <g key={c.time} opacity={hover === null || hover === i ? 1 : 0.78}>
              <line x1={geom.x(i)} x2={geom.x(i)} y1={geom.y(c.high)} y2={geom.y(c.low)} stroke={color} strokeWidth={1} />
              <rect x={geom.x(i) - bodyW / 2} y={top} width={bodyW} height={h} fill={color} rx={0.6} />
            </g>
          );
        })}

        {/* stop loss / take profits / average entry */}
        {overlay.stopLoss ? (
          <PriceLine y={geom.y(overlay.stopLoss)} x2={width - PAD.right} color="var(--short)" label="SL" value={overlay.stopLoss.toFixed(meta.digits > 3 ? 4 : 2)} />
        ) : null}
        {overlay.takeProfits.map((tp) => (
          <PriceLine
            key={tp.label}
            y={geom.y(tp.price)}
            x2={width - PAD.right}
            color="var(--long)"
            label={tp.label}
            value={tp.price.toFixed(meta.digits > 3 ? 4 : 2)}
          />
        ))}
        {overlay.averageEntry ? (
          <PriceLine
            y={geom.y(overlay.averageEntry)}
            x2={width - PAD.right}
            color="var(--accent)"
            label="AVG"
            value={overlay.averageEntry.toFixed(meta.digits > 3 ? 4 : 2)}
            solid
          />
        ) : null}

        {/* simulated trade markers */}
        {markers.map((m, i) => {
          const idx = candles.findIndex((c) => c.time === m.time);
          if (idx < 0) return null;
          const x = geom.x(idx);
          const y = geom.y(m.price);
          if (m.kind === "entry") {
            const up = m.direction === "long";
            return (
              <g key={`${m.kind}-${i}`}>
                <title>{m.label}</title>
                <path
                  d={up ? `M${x} ${y + 12} l5 8 h-10 z` : `M${x} ${y - 12} l5 -8 h-10 z`}
                  fill={up ? "var(--long)" : "var(--short)"}
                  stroke="var(--surface)"
                  strokeWidth={0.8}
                />
              </g>
            );
          }
          if (m.kind === "exit") {
            return (
              <g key={`${m.kind}-${i}`}>
                <title>{m.label}</title>
                <rect x={x - 3.2} y={y - 3.2} width={6.4} height={6.4} rx={1.2} fill="var(--surface)" stroke="var(--fg-muted)" strokeWidth={1.4} />
              </g>
            );
          }
          const color = m.kind === "stop" ? "var(--short)" : "var(--long)";
          return (
            <g key={`${m.kind}-${i}`} opacity={0.75}>
              <title>{m.label}</title>
              <line x1={x - 7} x2={x + 7} y1={y} y2={y} stroke={color} strokeWidth={1.3} strokeDasharray="3 2" />
            </g>
          );
        })}

        {/* last price marker */}
        <g>
          <line
            x1={PAD.left}
            x2={width - PAD.right}
            y1={geom.y(last.close)}
            y2={geom.y(last.close)}
            stroke="var(--fg-muted)"
            strokeWidth={0.8}
            strokeDasharray="1 3"
          />
          <rect
            x={width - PAD.right + 2}
            y={geom.y(last.close) - 7}
            width={PAD.right - 4}
            height={14}
            rx={3}
            fill="var(--fg-muted)"
          />
          <text
            x={width - PAD.right + 5}
            y={geom.y(last.close) + 3.5}
            fontSize={9.5}
            fill="var(--surface)"
            fontFamily="ui-monospace, monospace"
          >
            {last.close.toFixed(meta.digits > 3 ? 4 : 2)}
          </text>
        </g>

        {/* crosshair */}
        {hovered ? (
          <line
            x1={geom.x(hover!)}
            x2={geom.x(hover!)}
            y1={PAD.top}
            y2={height - PAD.bottom}
            stroke="var(--fg-subtle)"
            strokeWidth={0.8}
            strokeDasharray="2 3"
          />
        ) : null}
      </svg>

      {hovered ? (
        <div
          className="tabular pointer-events-none absolute top-2 rounded-lg border border-line bg-surface/95 px-2 py-1.5 text-[10.5px] shadow-[var(--shadow-card)] backdrop-blur"
          style={{ left: Math.min(Math.max(8, geom.x(hover!) - 60), Math.max(8, width - 160)) }}
        >
          <span className="text-subtle">O</span> <span className="text-fg">{hovered.open.toFixed(meta.digits > 3 ? 4 : 2)}</span>{" "}
          <span className="text-subtle">H</span> <span className="text-fg">{hovered.high.toFixed(meta.digits > 3 ? 4 : 2)}</span>{" "}
          <span className="text-subtle">L</span> <span className="text-fg">{hovered.low.toFixed(meta.digits > 3 ? 4 : 2)}</span>{" "}
          <span className="text-subtle">C</span>{" "}
          <span className={cn(hovered.close >= hovered.open ? "text-long" : "text-short")}>
            {hovered.close.toFixed(meta.digits > 3 ? 4 : 2)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function PriceLine({
  y,
  x2,
  color,
  label,
  value,
  solid,
}: {
  y: number;
  x2: number;
  color: string;
  label: string;
  value: string;
  solid?: boolean;
}) {
  return (
    <g>
      <line
        x1={PAD.left}
        x2={x2}
        y1={y}
        y2={y}
        stroke={color}
        strokeWidth={solid ? 1.3 : 1}
        strokeDasharray={solid ? undefined : "5 3"}
        opacity={0.9}
      />
      <rect x={PAD.left + 2} y={y - 7} width={26} height={13} rx={3} fill={color} opacity={0.16} />
      <text x={PAD.left + 5} y={y + 3.2} fontSize={9} fill={color} fontFamily="ui-monospace, monospace" fontWeight={700}>
        {label}
      </text>
      <title>{`${label} ${value}`}</title>
    </g>
  );
}
