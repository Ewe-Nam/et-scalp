"use client";

import { useFormStatus } from "react-dom";
import { signOutAction } from "@/lib/auth/actions";
import { IconButton } from "@/components/ui/Button";
import { SignOutIcon } from "@/components/shell/Icons";

function SignOutButton() {
  const { pending } = useFormStatus();
  return (
    <IconButton
      type="submit"
      label={pending ? "Signing out…" : "Sign out"}
      disabled={pending}
    >
      <SignOutIcon className="h-4 w-4" />
    </IconButton>
  );
}

/**
 * Who is signed in, and the way out.
 *
 * The address is shown on wide screens only — the top bar is already dense,
 * and on a single-operator desk the identity is rarely in doubt. The sign-out
 * control stays visible at every width.
 */
export function OperatorChip({ email }: { email: string }) {
  return (
    <form action={signOutAction} className="flex items-center gap-2">
      <span
        className="hidden max-w-[12rem] truncate rounded-lg border border-line bg-surface-2 px-2 py-1 text-[10.5px] text-muted lg:block"
        title={`Signed in as ${email}`}
      >
        {email}
      </span>
      <SignOutButton />
    </form>
  );
}
