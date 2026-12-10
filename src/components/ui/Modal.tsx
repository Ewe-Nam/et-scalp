"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button } from "./Button";

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: "sm" | "md" | "lg";
}) {
  const ref = useRef<HTMLDivElement>(null);

  /**
   * `onClose` held in a ref rather than listed as a dependency.
   *
   * Callers pass an inline arrow, so its identity changes on every render of
   * the page behind the dialog. While this effect depended on it, every such
   * render re-ran the effect — and the effect calls `focus()` on the dialog.
   * That was invisible while the page only re-rendered when the operator did
   * something. Once the desk moved to the server the page re-renders on every
   * poll, so the dialog stole focus back from whatever field was being typed
   * into, two or three times a sentence.
   */
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  /**
   * Whether the press that may become a click started on the backdrop.
   *
   * A native `<select>` renders its option list outside the dialog, so the
   * click that dismisses it can land on the backdrop and take the whole form
   * with it — the same way releasing a text selection dragged past the edge
   * of the dialog would. Closing only when the press both started and ended
   * on the backdrop makes "click away to dismiss" mean what it looks like.
   */
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6">
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
        onPointerDown={(e) => {
          pressedBackdrop.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget && pressedBackdrop.current) onClose();
          pressedBackdrop.current = false;
        }}
        aria-hidden
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        tabIndex={-1}
        className={cn(
          "rise relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-surface shadow-[var(--shadow-pop)] outline-none sm:rounded-2xl",
          width === "sm" && "sm:max-w-md",
          width === "md" && "sm:max-w-xl",
          width === "lg" && "sm:max-w-3xl",
        )}
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold tracking-tight text-fg">{title}</h2>
            {description ? (
              <p className="mt-1 text-[12px] leading-relaxed text-muted">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            title="Close dialog"
            className="-mr-1 rounded-md p-1 text-subtle transition hover:bg-surface-2 hover:text-fg"
          >
            <svg viewBox="0 0 14 14" className="h-3.5 w-3.5">
              <path d="M2 2 12 12M12 2 2 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        {children ? <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div> : null}
        {footer ? (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2 px-5 py-3">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  tone = "danger",
  details,
  suppressible,
}: {
  open: boolean;
  onClose: () => void;
  /**
   * Receives whether the operator asked not to be shown this again.
   *
   * Handlers that do not offer the option can keep ignoring the argument.
   */
  onConfirm: (dontAskAgain: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  tone?: "danger" | "primary" | "warn";
  details?: ReactNode;
  /** Offers "Do not ask me again" for this action. Off unless asked for. */
  suppressible?: boolean;
}) {
  const [skip, setSkip] = useState(false);

  // The tick is per-opening, not sticky: a box left ticked from last time
  // would silence the next action the operator did not mean to silence.
  useEffect(() => {
    if (open) setSkip(false);
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      width="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant={tone === "danger" ? "danger" : tone === "warn" ? "warn" : "primary"}
            onClick={() => {
              onConfirm(skip);
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {details ? (
        <div className="rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-[12px] leading-relaxed text-muted">
          {details}
        </div>
      ) : null}

      {suppressible ? (
        <label className="mt-3 flex cursor-pointer select-none items-center gap-2 text-[12px] text-muted">
          <input
            type="checkbox"
            checked={skip}
            onChange={(e) => setSkip(e.target.checked)}
            className="h-3.5 w-3.5 cursor-pointer accent-accent"
          />
          Do not ask me again for this action
        </label>
      ) : null}
    </Modal>
  );
}
