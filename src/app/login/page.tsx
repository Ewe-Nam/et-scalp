import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { LoginForm } from "@/components/auth/LoginForm";
import { PaperBadge } from "@/components/ui/Badge";
import { InlineNote } from "@/components/ui/Misc";

export const metadata: Metadata = {
  title: "Sign in — ET Scalp",
};

export const dynamic = "force-dynamic";

/** Applies the stored theme before paint, as the desk's own layout does. */
const THEME_SCRIPT = `(function(){try{var raw=localStorage.getItem('et-scalp');var t='dark';if(raw){var p=JSON.parse(raw);if(p&&p.state&&p.state.theme)t=p.state.theme;}document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default async function LoginPage() {
  // Someone already signed in has no business on this page.
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (session) {
    redirect("/");
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-5 py-12">
      <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />

      {/*
        Left-aligned and unboxed. A centred card in the middle of an empty page
        is the default for every sign-in screen ever built; this one reads as
        the label plate on an instrument, which is what the desk behind it is.
      */}
      <div className="w-full max-w-[23rem]">
        <header className="mb-7">
          <p className="tabular text-[11.5px] tracking-[0.02em] text-subtle">EwenamTech</p>
          <h1 className="mt-1.5 text-[27px] font-semibold tracking-[-0.03em] text-fg">ET Scalp</h1>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            Sign in to reach the control desk.
          </p>
        </header>

        <LoginForm />

        <div className="mt-7 space-y-3 border-t border-line pt-5">
          <InlineNote tone="paper">
            <span>
              <PaperBadge compact className="mr-1.5 align-middle" />
              This desk simulates trading activity. No order it places reaches a broker, and it
              holds no broker credentials.
            </span>
          </InlineNote>

          <p className="text-[11.5px] leading-relaxed text-subtle">
            Accounts are not self-service. The operator account is created from the command line
            with{" "}
            <code className="rounded bg-surface-2 px-1 py-0.5 text-[11px]">operator:create</code>.
          </p>
        </div>
      </div>
    </div>
  );
}
