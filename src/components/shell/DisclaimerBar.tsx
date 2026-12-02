export function DisclaimerBar() {
  return (
    <div className="sticky top-0 z-30 flex h-8 items-center justify-center gap-2 border-b border-paper/25 bg-paper-soft px-4 text-center text-[11px] font-medium text-paper">
      <span className="hidden h-1.5 w-1.5 shrink-0 rounded-full bg-paper sm:block" />
      <p className="truncate">
        <strong className="font-bold uppercase tracking-[0.08em]">Paper trading only</strong>
        <span aria-hidden className="mx-2 inline-block h-2.5 w-px translate-y-px bg-paper/40" />
        <span className="hidden sm:inline">
          Real order execution is disabled in this release. Every number on this desk is simulated.
        </span>
        <span className="sm:hidden">Real execution disabled — all data simulated.</span>
      </p>
    </div>
  );
}
