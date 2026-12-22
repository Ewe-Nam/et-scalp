"use client";

import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const CONTROL =
  "w-full rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[12.5px] text-fg " +
  "transition placeholder:text-subtle hover:border-line-strong " +
  "focus:border-accent focus:outline-2 focus:outline-offset-0 focus:outline-accent/30 " +
  "disabled:cursor-not-allowed disabled:opacity-50";

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  badge,
  className,
  hideLabel,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
  badge?: ReactNode;
  className?: string;
  /** Keeps the label for screen readers but hides it visually. */
  hideLabel?: boolean;
}) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className={cn("flex items-center justify-between gap-2", hideLabel && !badge && "sr-only")}>
        <label
          htmlFor={htmlFor}
          className={cn("text-[11.5px] font-medium leading-tight text-muted", hideLabel && "sr-only")}
        >
          {label}
        </label>
        {badge}
      </div>
      {children}
      {error ? (
        <p className="text-[11px] leading-snug text-short">{error}</p>
      ) : hint ? (
        <p className="text-[11px] leading-snug text-subtle">{hint}</p>
      ) : null}
    </div>
  );
}

export interface NumberFieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "type"> {
  label: ReactNode;
  value: number;
  onValueChange: (value: number) => void;
  suffix?: string;
  hint?: ReactNode;
  error?: ReactNode;
  badge?: ReactNode;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  /**
   * Keeps what was typed and reports NaN unless all of it is a number. Without
   * it the odd character is dropped, which turns a typed "0,5" into 5.
   */
  strict?: boolean;
}

/** The number `text` spells in plain digits, or NaN. Nothing is dropped. */
export function strictNumber(text: string): number {
  const t = text.trim();
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
}

/**
 * A number field you can actually type in.
 *
 * It used to be a `type="number"` input bound straight to the number, which
 * made several ordinary edits impossible rather than merely awkward:
 *
 *   - Decimals. Typing "1.5" passes through the intermediate "1.", which a
 *     number input reports as the empty string in Chrome and Safari. That
 *     became NaN, the field blanked itself mid-keystroke, and the decimal
 *     point was swallowed. There was no way to type a fractional lot size.
 *   - Replacing a value. A field showing 0 that you type into reads "05000"
 *     for a moment, and anything the browser considers an invalid
 *     intermediate is handed back as "", wiping what you had typed.
 *   - The scroll wheel over a focused number input silently changes it.
 *
 * It keeps the keystrokes now and converts separately: `text` is what you
 * typed, and a number is emitted only when what you typed is one. The prop
 * still wins whenever it disagrees with the committed text, so a value
 * changed elsewhere - a preset applied, a draft reset - still lands here.
 * `type="text"` with a decimal `inputMode` keeps the phone keypad numeric
 * while losing the browser's own parsing, which is the part that was wrong.
 * Blur tidies what is left behind, so "1." settles as "1".
 */
/**
 * Whether the prop should replace what is in the box, and with what.
 *
 * Pulled out of the component so it can be tested, because getting it wrong
 * does not produce a wrong number — it takes the whole page down. An empty box
 * is NaN, `NaN !== NaN` is always true, and the comparison below runs during
 * render and sets state when it finds a difference. React does not apply its
 * `Object.is` bail-out to a render-phase update, so "always different" meant a
 * render loop, and React aborts at 25 with "Too many re-renders" — which this
 * app had no error boundary for at the time, so the page died the moment
 * anyone cleared a number field to type a new figure into it. `(desk)/error`
 * would now catch it, but catching it still means losing the screen.
 *
 * `Object.is` rather than `!==` is the whole fix: it calls NaN equal to NaN,
 * so an empty box agrees with itself and the loop never starts.
 */
export function syncFieldText(
  value: number,
  lastProp: number,
  text: string,
): { adopt: boolean; text: string } {
  if (Object.is(value, lastProp)) return { adopt: false, text };

  // The prop wins whenever it says something the text does not already say —
  // a preset applied, a draft reset, a value clamped by the parent. Comparing
  // the parsed text rather than the strings is what keeps "1." and "1.0"
  // alive while they are still being typed, and what stops this undoing the
  // keystroke that caused the prop to change in the first place.
  const parsed = text.trim() === "" ? NaN : Number(text);
  const agrees = Number.isNaN(parsed) ? !Number.isFinite(value) : parsed === value;
  return { adopt: true, text: agrees ? text : Number.isFinite(value) ? String(value) : "" };
}

export function NumberField({
  label,
  value,
  onValueChange,
  suffix,
  hint,
  error,
  badge,
  min,
  max,
  step = 1,
  className,
  strict,
  ...rest
}: NumberFieldProps) {
  const id = useId();
  void step;

  const asText = (n: number) => (Number.isFinite(n) ? String(n) : "");
  const asNumber = (t: string) => (t.trim() === "" ? NaN : Number(t));

  const [text, setText] = useState(() => asText(value));
  const [lastProp, setLastProp] = useState(value);

  const sync = syncFieldText(value, lastProp, text);
  if (sync.adopt) {
    setLastProp(value);
    if (sync.text !== text) setText(sync.text);
  }

  const invalid =
    !!error ||
    (min !== undefined && value < min) ||
    (max !== undefined && value > max) ||
    Number.isNaN(value);

  return (
    <Field label={label} hint={hint} error={error} htmlFor={id} badge={badge} className={className}>
      <div className="relative">
        <input
          {...rest}
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          aria-invalid={invalid || undefined}
          onChange={(e) => {
            if (strict) {
              setText(e.target.value);
              onValueChange(strictNumber(e.target.value));
              return;
            }
            // Digits, one leading minus and one decimal point. Anything else
            // is not part of a number, so it is dropped rather than parsed.
            const cleaned = e.target.value
              .replace(/[^0-9.-]/g, "")
              .replace(/(?!^)-/g, "")
              .replace(/\.(?=[^.]*\.)/g, "");
            setText(cleaned);
            onValueChange(asNumber(cleaned));
          }}
          onBlur={(e) => {
            // Settles what is left over: "1." becomes "1", "" stays empty.
            // A strict field leaves what it could not read for the operator to fix.
            if (!strict || Number.isFinite(value)) setText(asText(value));
            rest.onBlur?.(e);
          }}
          className={cn(
            CONTROL,
            "tabular pr-10",
            invalid && "border-short focus:border-short focus:outline-short/25",
          )}
        />
        {suffix ? (
          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-subtle">
            {suffix}
          </span>
        ) : null}
      </div>
    </Field>
  );
}

export function TextField({
  label,
  value,
  onValueChange,
  hint,
  error,
  placeholder,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  label: ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  hint?: ReactNode;
  error?: ReactNode;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id} className={className}>
      <input
        id={id}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onValueChange(e.target.value)}
        aria-invalid={!!error || undefined}
        {...rest}
        className={cn(CONTROL, error && "border-short")}
      />
    </Field>
  );
}

export interface SelectFieldProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value"> {
  label: ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  options: Array<{ value: string; label: string; disabled?: boolean }>;
  hint?: ReactNode;
  error?: ReactNode;
  badge?: ReactNode;
  hideLabel?: boolean;
}

export function SelectField({
  label,
  value,
  onValueChange,
  options,
  hint,
  error,
  badge,
  className,
  hideLabel,
  ...rest
}: SelectFieldProps) {
  const id = useId();
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      htmlFor={id}
      badge={badge}
      className={className}
      hideLabel={hideLabel}
    >
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          {...rest}
          className={cn(CONTROL, "appearance-none pr-8")}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <svg
          viewBox="0 0 12 12"
          aria-hidden
          className="pointer-events-none absolute right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-subtle"
        >
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </div>
    </Field>
  );
}

export function Toggle({
  checked,
  onCheckedChange,
  label,
  description,
  disabled,
  className,
}: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2.5 transition hover:border-line-strong",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <span className="min-w-0">
        <span className="block text-[12.5px] font-medium text-fg">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-[11px] leading-snug text-subtle">{description}</span>
        ) : null}
      </span>
      <span className="relative mt-0.5 shrink-0">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onCheckedChange(e.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className={cn(
            "block h-5 w-9 rounded-full border transition-colors",
            checked ? "border-accent/40 bg-accent" : "border-line-strong bg-surface-3",
          )}
        />
        <span
          aria-hidden
          className={cn(
            "absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform",
            checked && "translate-x-4",
          )}
        />
      </span>
    </label>
  );
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div
      role="group"
      className={cn(
        "inline-flex rounded-lg border border-line bg-surface-2 p-0.5",
        className,
      )}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            disabled={o.disabled}
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "rounded-[6px] font-medium transition",
              size === "sm" ? "px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-[12px]",
              active
                ? "bg-surface text-fg shadow-[var(--shadow-card)]"
                : "text-muted hover:text-fg",
              o.disabled && "cursor-not-allowed opacity-40",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function CheckboxPill({
  checked,
  onCheckedChange,
  label,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={cn(
        "inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition",
        checked
          ? "border-accent/40 bg-accent-soft text-accent"
          : "border-line bg-surface-2 text-muted hover:border-line-strong hover:text-fg",
        disabled && "cursor-not-allowed opacity-45",
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onCheckedChange(e.target.checked)}
        className="sr-only"
      />
      <span
        aria-hidden
        className={cn(
          "flex h-3 w-3 items-center justify-center rounded-[3px] border",
          checked ? "border-accent bg-accent text-accent-fg" : "border-line-strong",
        )}
      >
        {checked ? (
          <svg viewBox="0 0 10 10" className="h-2 w-2">
            <path d="M1.5 5.2 3.8 7.5 8.5 2.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : null}
      </span>
      {label}
    </label>
  );
}
