"use client";

import { useMemo } from "react";
import type { DailySummary } from "@/lib/types";
import type { EquityPoint } from "@/lib/metrics";
import { money } from "@/lib/format";
import { useElementWidth } from "@/components/chart/useElementWidth";
import { Card, CardHeader } from "@/components/ui/Card";
import { SimulatedTag } from "@/components/ui/Badge";

const PAD = { top: 12, right: 52, bottom: 20, left: 8 };

export function EquityCurveChart({ points, height = 190 }: { points: EquityPoint[]; height?: number }) {
  const { ref, width } = useElementWidth<HTMLDivElement>();

  const path = useMemo(() => {
    if (points.length < 2) return null;
    const innerW = Math.max(60, width - PAD.left - PAD.right);
    const innerH = height - PAD.top - PAD.bottom;
    const vals = points.map((p) => p.equity);
    const min = Math.min(0, ...vals);
    const max = Math.max(0, ...vals);
    const x = (i: number) => PAD.left + (i / (points.length - 1)) * innerW;
    const y = (v: number) => PAD.top + ((max - v) / (max - min || 1)) * innerH;
    const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(p.equity).toFixed(1)}`).join(" ");
    const area = `${line} L${x(points.length - 1).toFixed(1)} ${y(min).toFixed(1)} L${x(0).toFixed(1)} ${y(min).toFixed(1)} Z`;
    return { line, area, min, max, x, y, zero: y(0) };
  }, [points, width, height]);

  return (
    <Card>
      <CardHeader
        title="Cumulative simulated P&L"
        subtitle="Running total of closed simulated trades for this account."
        actions={<SimulatedTag />}
      />
      <div ref={ref} className="px-2 pb-2 pt-1 sm:px-3">
        {!path ? (
          <p className="py-10 text-center text-[12px] text-subtle">
            Not enough closed trades to draw a curve yet.
          </p>
        ) : (
          <svg width={width} height={height} role="img" aria-label="Cumulative simulated profit and loss">
            <defs>
              <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={path.zero}
              y2={path.zero}
              stroke="var(--border-strong)"
              strokeDasharray="2 4"
            />
            <path d={path.area} fill="url(#eqFill)" />
            <path d={path.line} fill="none" stroke="var(--accent)" strokeWidth={1.6} strokeLinejoin="round" />
            {[path.max, (path.max + path.min) / 2, path.min].map((v, i) => (
              <text
                key={i}
                x={width - PAD.right + 6}
                y={path.y(v) + 3.5}
                fontSize={9.5}
                fill="var(--fg-subtle)"
                fontFamily="ui-monospace, monospace"
              >
                {money(v, "USD", 0)}
              </text>
            ))}
          </svg>
        )}
      </div>
    </Card>
  );
}

export function DrawdownChart({ points, height = 150 }: { points: EquityPoint[]; height?: number }) {
  const { ref, width } = useElementWidth<HTMLDivElement>();

  const path = useMemo(() => {
    if (points.length < 2) return null;
    const innerW = Math.max(60, width - PAD.left - PAD.right);
    const innerH = height - PAD.top - PAD.bottom;
    const min = Math.min(...points.map((p) => p.drawdown), 0);
    const x = (i: number) => PAD.left + (i / (points.length - 1)) * innerW;
    const y = (v: number) => PAD.top + ((0 - v) / (0 - min || 1)) * innerH;
    const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(p.drawdown).toFixed(1)}`).join(" ");
    return {
      line,
      area: `${line} L${x(points.length - 1).toFixed(1)} ${y(0).toFixed(1)} L${x(0).toFixed(1)} ${y(0).toFixed(1)} Z`,
      min,
      y,
    };
  }, [points, width, height]);

  return (
    <Card>
      <CardHeader
        title="Simulated drawdown"
        subtitle="Distance below the running equity peak — read alongside win rate."
        actions={<SimulatedTag />}
      />
      <div ref={ref} className="px-2 pb-2 pt-1 sm:px-3">
        {!path ? (
          <p className="py-8 text-center text-[12px] text-subtle">No drawdown to show yet.</p>
        ) : (
          <svg width={width} height={height} role="img" aria-label="Simulated drawdown over time">
            <defs>
              <linearGradient id="ddFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--short)" stopOpacity="0.05" />
                <stop offset="100%" stopColor="var(--short)" stopOpacity="0.3" />
              </linearGradient>
            </defs>
            <path d={path.area} fill="url(#ddFill)" />
            <path d={path.line} fill="none" stroke="var(--short)" strokeWidth={1.4} />
            <text
              x={width - PAD.right + 6}
              y={path.y(path.min) + 3.5}
              fontSize={9.5}
              fill="var(--fg-subtle)"
              fontFamily="ui-monospace, monospace"
            >
              {money(path.min, "USD", 0)}
            </text>
          </svg>
        )}
      </div>
    </Card>
  );
}

export function DailyPnlChart({ days, height = 150 }: { days: DailySummary[]; height?: number }) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const rows = days.slice(-30);

  const geom = useMemo(() => {
    if (rows.length === 0) return null;
    const innerW = Math.max(60, width - PAD.left - PAD.right);
    const innerH = height - PAD.top - PAD.bottom;
    const max = Math.max(...rows.map((d) => Math.abs(d.pnl)), 1);
    const step = innerW / rows.length;
    const zero = PAD.top + innerH / 2;
    return { step, zero, innerH, scale: (v: number) => (v / max) * (innerH / 2) };
  }, [rows, width, height]);

  return (
    <Card>
      <CardHeader
        title="Daily simulated P&L"
        subtitle={`Last ${rows.length} trading day(s).`}
        actions={<SimulatedTag />}
      />
      <div ref={ref} className="px-2 pb-2 pt-1 sm:px-3">
        {!geom ? (
          <p className="py-8 text-center text-[12px] text-subtle">No daily results yet.</p>
        ) : (
          <svg width={width} height={height} role="img" aria-label="Daily simulated profit and loss">
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={geom.zero}
              y2={geom.zero}
              stroke="var(--border-strong)"
            />
            {rows.map((d, i) => {
              const h = Math.max(1.5, Math.abs(geom.scale(d.pnl)));
              const up = d.pnl >= 0;
              return (
                <g key={d.date}>
                  <title>{`${d.date}: ${money(d.pnl, "USD", 2)} over ${d.trades} simulated trades`}</title>
                  <rect
                    x={PAD.left + i * geom.step + geom.step * 0.2}
                    y={up ? geom.zero - h : geom.zero}
                    width={Math.max(2, geom.step * 0.6)}
                    height={h}
                    rx={1}
                    fill={up ? "var(--long)" : "var(--short)"}
                    opacity={0.85}
                  />
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </Card>
  );
}
