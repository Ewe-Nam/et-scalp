export interface NavItem {
  href: string;
  label: string;
  description: string;
  icon: "bot" | "trades" | "accounts" | "journal" | "history";
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/bot", label: "Bot", description: "Strategy, limits and live control", icon: "bot" },
  { href: "/trades", label: "Trades", description: "Open and pending simulated orders", icon: "trades" },
  { href: "/accounts", label: "Accounts", description: "Broker connections and mapping", icon: "accounts" },
  { href: "/journal", label: "Journal", description: "Event timeline", icon: "journal" },
  { href: "/history", label: "History", description: "Closed trades and performance", icon: "history" },
];
