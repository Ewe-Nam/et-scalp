"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

type Variant =
  | "primary"
  | "secondary"
  | "ghost"
  | "danger"
  | "danger-quiet"
  | "warn"
  | "success";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-accent-fill text-accent-fill-fg hover:brightness-115 active:brightness-95 border border-transparent",
  secondary:
    "bg-surface-2 text-fg border border-line hover:border-line-strong hover:bg-surface-3",
  ghost: "bg-transparent text-muted border border-transparent hover:bg-surface-2 hover:text-fg",
  danger: "bg-short text-white border border-transparent hover:brightness-110",
  /*
    A destructive action that repeats.

    `danger` is a solid red fill, which is right for the one button in a
    confirm dialog and wrong for a button that appears on every row of a
    table: eight filled red buttons down the right edge out-shout the P&L
    column, and this theme's whole premise is that a red number is the
    loudest thing on a screen. This still reads as destructive, and still
    loses to the numbers.
  */
  "danger-quiet":
    "bg-surface-2 text-short border border-short/25 hover:border-short/55 hover:bg-short-soft",
  warn: "bg-warn-soft text-warn border border-warn/30 hover:brightness-105",
  success: "bg-long-soft text-long border border-long/30 hover:brightness-105",
};

const SIZES: Record<Size, string> = {
  sm: "h-7 px-2.5 text-[11.5px] gap-1.5 rounded-md",
  md: "h-8.5 px-3 text-[12.5px] gap-2 rounded-lg",
  lg: "h-10 px-4 text-[13.5px] gap-2 rounded-lg",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  block?: boolean;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  block,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        "inline-flex items-center justify-center font-medium transition-[background,border-color,filter,opacity] duration-150",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        "disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:brightness-100",
        VARIANTS[variant],
        SIZES[size],
        block && "w-full",
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonProps & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cn(
        "inline-flex h-7.5 w-7.5 items-center justify-center rounded-md border border-line bg-surface-2 text-muted",
        "transition hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        "disabled:cursor-not-allowed disabled:opacity-40",
        className,
      )}
    >
      {children}
    </button>
  );
}
