"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { signInAction, type LoginState } from "@/app/login/actions";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { InlineNote } from "@/components/ui/Misc";

const CONTROL =
  "w-full rounded-lg border border-line bg-surface-2 px-2.5 py-2 text-[13px] text-fg " +
  "transition placeholder:text-subtle hover:border-line-strong " +
  "focus:border-accent focus:outline-2 focus:outline-offset-0 focus:outline-accent/30 " +
  "disabled:cursor-not-allowed disabled:opacity-50";

const INITIAL: LoginState = { error: null, email: "" };

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" size="lg" block disabled={pending}>
      {pending ? "Signing in…" : "Sign in"}
    </Button>
  );
}

export function LoginForm() {
  const [state, formAction] = useActionState(signInAction, INITIAL);

  return (
    <form action={formAction} className="space-y-3.5">
      <Field label="Email" htmlFor="email">
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          autoFocus
          defaultValue={state.email}
          className={CONTROL}
          placeholder="operator@example.com"
        />
      </Field>

      <Field label="Password" htmlFor="password">
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className={CONTROL}
        />
      </Field>

      {/* aria-live so the error is announced when it replaces a pending state. */}
      <div aria-live="polite">
        {state.error ? <InlineNote tone="short">{state.error}</InlineNote> : null}
      </div>

      <SubmitButton />
    </form>
  );
}
