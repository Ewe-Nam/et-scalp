"use client";

import { AccountSelector } from "./AccountSelector";

/**
 * On small screens the top bar has no room for the account selector, so it is
 * surfaced at the top of the content instead. Bot state is NOT repeated here —
 * it belongs to the Live Overview status panel and its controls.
 */
export function MobileContextBar() {
  return (
    <div className="mb-3 md:hidden">
      <AccountSelector />
    </div>
  );
}
