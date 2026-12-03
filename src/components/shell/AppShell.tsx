"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { hydrateDesk, useDesk } from "@/lib/store/useDesk";
import { SideNav } from "./SideNav";
import { TopBar } from "./TopBar";
import { RightPanel } from "./RightPanel";
import { BottomNav } from "./BottomNav";
import { DisclaimerBar } from "./DisclaimerBar";
import { MobileContextBar } from "./MobileContextBar";
import { ComplianceBreachLogger } from "@/components/compliance/ComplianceBreachLogger";
import { useQuoteFeed } from "@/lib/quotes/useQuoteFeed";

/**
 * Interval for the simulated price ticker.
 *
 * This now only does anything when no feed is configured — `advanceSimulation` is a
 * no-op in any other state. The real prices arrive through `useQuoteFeed`.
 */
const TICK_MS = 2500;

/**
 * Routes where the risk rail earns its width.
 *
 * It used to sit on every page, repeating the same panel and taking 21rem from
 * the main column — which is why the trades table scrolled sideways on a
 * 1280px screen. Live risk belongs beside the bot controls and the overview;
 * everywhere else the table or form needs the room. The top-bar toggle still
 * opens it as a drawer on any page, so the numbers are never more than a click
 * away.
 */
const RAIL_ROUTES = new Set(["/", "/bot"]);

export function AppShell({
  children,
  operatorEmail,
}: {
  children: ReactNode;
  /** Supplied by the (desk) layout, which has already validated the session. */
  operatorEmail: string;
}) {
  const theme = useDesk((s) => s.theme);
  const rightPanelOpen = useDesk((s) => s.rightPanelOpen);
  const advanceSimulation = useDesk((s) => s.advanceSimulation);
  const [navOpen, setNavOpen] = useState(false);
  const [panelDrawerOpen, setPanelDrawerOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    void hydrateDesk();
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  // Real prices, when a feed is configured. Mounted here rather than on the
  // bot page so that equity and open P&L are marked against the market
  // wherever the operator happens to be standing.
  useQuoteFeed();

  useEffect(() => {
    const id = window.setInterval(() => advanceSimulation(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, [advanceSimulation]);

  useEffect(() => {
    setNavOpen(false);
    setPanelDrawerOpen(false);
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      {/* Renders nothing; records observed behaviour breaches in the journal. */}
      <ComplianceBreachLogger />
      <DisclaimerBar />
      <TopBar
        operatorEmail={operatorEmail}
        onMenu={() => setNavOpen(true)}
        onTogglePanel={() => setPanelDrawerOpen((v) => !v)}
      />

      <div className="mx-auto flex w-full max-w-[1800px] flex-1 gap-0">
        {/* Desktop navigation rail */}
        <aside className="sticky top-[var(--chrome-h)] hidden h-[calc(100vh-var(--chrome-h))] w-60 shrink-0 border-r border-line bg-surface/60 backdrop-blur lg:block">
          <SideNav />
        </aside>

        {/* Mobile navigation drawer */}
        {navOpen ? (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-black/50" onClick={() => setNavOpen(false)} aria-hidden />
            <div className="rise absolute inset-y-0 left-0 w-[17rem] border-r border-line bg-surface shadow-[var(--shadow-pop)]">
              <SideNav onNavigate={() => setNavOpen(false)} showClose onClose={() => setNavOpen(false)} />
            </div>
          </div>
        ) : null}

        <main className="min-w-0 flex-1 px-4 pb-24 pt-4 sm:px-5 lg:pb-8">
          <MobileContextBar />
          {children}
        </main>

        {/* Desktop right panel — only where live risk is the subject */}
        {rightPanelOpen && RAIL_ROUTES.has(pathname) ? (
          <aside className="sticky top-[var(--chrome-h)] hidden h-[calc(100vh-var(--chrome-h))] w-[21rem] shrink-0 overflow-y-auto border-l border-line bg-surface/60 backdrop-blur xl:block">
            <RightPanel />
          </aside>
        ) : null}

        {/* Mobile / tablet right panel drawer */}
        {panelDrawerOpen ? (
          <div className="fixed inset-0 z-40 xl:hidden">
            <div
              className="absolute inset-0 bg-black/50"
              onClick={() => setPanelDrawerOpen(false)}
              aria-hidden
            />
            <div className="rise absolute inset-y-0 right-0 w-[min(22rem,92vw)] overflow-y-auto border-l border-line bg-surface shadow-[var(--shadow-pop)]">
              <RightPanel onClose={() => setPanelDrawerOpen(false)} />
            </div>
          </div>
        ) : null}
      </div>

      <BottomNav />
    </div>
  );
}
