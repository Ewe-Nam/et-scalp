"use client";

import { cn } from "@/lib/cn";
import { useDesk, type WorkspaceTab } from "@/lib/store/useDesk";
import { PageHeader } from "@/components/ui/PageHeader";
import { StrategyWorkspace } from "@/components/workspace/StrategyWorkspace";
import { PositionControlWorkspace } from "@/components/workspace/PositionControlWorkspace";
import { LiveOverviewWorkspace } from "@/components/workspace/LiveOverviewWorkspace";

const TABS: Array<{ id: WorkspaceTab; label: string; blurb: string }> = [
  { id: "strategy", label: "Strategy", blurb: "Signal engine, scope and filters" },
  { id: "position-control", label: "Position Control", blurb: "Sizing, counts, stops and limits" },
  { id: "live", label: "Live Overview", blurb: "Status, controls and simulated performance" },
];

export default function BotPage() {
  const tab = useDesk((s) => s.workspaceTab);
  const setTab = useDesk((s) => s.setWorkspaceTab);

  return (
    <div className="pb-4">
      <PageHeader
        title="Bot"
        description="Configure the signal engine, set every position and risk limit, then run the bot against simulated price action. Paper mode, bot state and readiness live in the Live Overview status panel."
      />

      <div
        role="tablist"
        aria-label="Bot workspace"
        className="mb-4 flex w-full gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1"
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={cn(
                "flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-left transition",
                active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg",
              )}
            >
              <span className="block text-[12.5px] font-semibold">{t.label}</span>
              <span className={cn("block text-[10.5px]", active ? "text-accent/80" : "text-subtle")}>
                {t.blurb}
              </span>
            </button>
          );
        })}
      </div>

      {tab === "strategy" ? <StrategyWorkspace /> : null}
      {tab === "position-control" ? <PositionControlWorkspace /> : null}
      {tab === "live" ? <LiveOverviewWorkspace /> : null}
    </div>
  );
}
