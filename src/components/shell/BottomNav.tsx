"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { NAV_ITEMS } from "./nav";
import { NAV_ICONS } from "./Icons";

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur-md lg:hidden">
      <ul className="mx-auto flex max-w-xl">
        {NAV_ITEMS.map((item) => {
          const Icon = NAV_ICONS[item.icon];
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={item.description}
                className={cn(
                  "relative flex min-h-[3rem] flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] transition",
                  active ? "font-semibold text-accent" : "font-medium text-subtle",
                )}
              >
                {/* Unambiguous active marker, not colour alone */}
                {active ? (
                  <span
                    aria-hidden
                    className="absolute inset-x-3 top-0 h-[2px] rounded-b-full bg-accent"
                  />
                ) : null}
                <Icon className="h-[18px] w-[18px]" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="h-[env(safe-area-inset-bottom)]" />
    </nav>
  );
}
