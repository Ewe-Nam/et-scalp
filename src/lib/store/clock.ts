"use client";

import { useEffect, useState } from "react";
import { SEED_NOW_MS } from "../mock/seed";

/**
 * A ticking clock that starts at the seed anchor so that the server render and
 * the first client render agree, then switches to real time after mount.
 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(SEED_NOW_MS);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}
