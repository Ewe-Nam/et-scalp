"use client";

import Link from "next/link";
import { useDesk } from "@/lib/store/useDesk";
import { IconButton } from "@/components/ui/Button";
import { AccountSelector } from "./AccountSelector";
import { FeedBadge } from "./FeedBadge";
import { OperatorChip } from "@/components/auth/OperatorChip";
import { MenuIcon, MoonIcon, PanelIcon, SunIcon } from "./Icons";

export function TopBar({
  operatorEmail,
  onMenu,
  onTogglePanel,
}: {
  operatorEmail: string;
  onMenu: () => void;
  onTogglePanel: () => void;
}) {
  const theme = useDesk((s) => s.theme);
  const setTheme = useDesk((s) => s.setTheme);
  const rightPanelOpen = useDesk((s) => s.rightPanelOpen);
  const toggleRightPanel = useDesk((s) => s.toggleRightPanel);

  return (
    <header className="sticky top-8 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/85 px-4 backdrop-blur-md sm:px-5">
      <span className="lg:hidden">
        <IconButton label="Open navigation" onClick={onMenu}>
          <MenuIcon className="h-4 w-4" />
        </IconButton>
      </span>

      <Link href="/bot" className="flex min-w-0 items-center gap-2.5">
        <Mark />
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-semibold leading-tight tracking-tight text-fg">
            ET Scalp
          </span>
          <span className="hidden text-[10px] leading-tight tracking-[0.06em] text-subtle sm:block">
            Multi-broker scalping control
          </span>
        </span>
      </Link>

      <div className="mx-1 hidden h-6 w-px bg-line md:block" />

      {/* The account selector is the only live control here. Paper mode is on the
          banner above, and bot state belongs to the Live Overview status panel. */}
      <div className="hidden min-w-0 flex-1 items-center gap-2.5 md:flex">
        <AccountSelector compact />
      </div>

      <div className="flex flex-1 justify-end items-center gap-2 md:flex-none">
        <FeedBadge />

        <IconButton
          label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        >
          {theme === "dark" ? <SunIcon className="h-4 w-4" /> : <MoonIcon className="h-4 w-4" />}
        </IconButton>

        <span className="hidden xl:block">
          <IconButton
            label={rightPanelOpen ? "Hide risk panel" : "Show risk panel"}
            onClick={toggleRightPanel}
          >
            <PanelIcon className="h-4 w-4" />
          </IconButton>
        </span>
        <span className="xl:hidden">
          <IconButton label="Open risk panel" onClick={onTogglePanel}>
            <PanelIcon className="h-4 w-4" />
          </IconButton>
        </span>

        <span className="mx-0.5 h-6 w-px bg-line" />

        <OperatorChip email={operatorEmail} />
      </div>
    </header>
  );
}

function Mark() {
  return (
    <span className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-accent/30 bg-accent-soft">
      <svg viewBox="0 0 20 20" className="h-4 w-4 text-accent" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 2.4 16.2 5v4.8c0 3.5-2.5 6.7-6.2 8-3.7-1.3-6.2-4.5-6.2-8V5z" />
        <path d="M7.2 10.2 9.1 12l3.7-4" />
      </svg>
    </span>
  );
}
