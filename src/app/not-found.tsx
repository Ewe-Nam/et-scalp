import type { Metadata } from "next";
import Link from "next/link";
import { PaperBadge } from "@/components/ui/Badge";
import { InlineNote } from "@/components/ui/Misc";

export const metadata: Metadata = {
  title: "Not found — ET Scalp",
};

/**
 * Any URL this app does not serve.
 *
 * It lives at the root rather than inside the `(desk)` group, because an
 * address that matches no route never reaches the group — and so never reaches
 * the session check that the group's layout performs. That is the right place
 * for it: this page must be safe to show someone who is not signed in, which
 * is why it says nothing about the desk's contents and offers one way back.
 *
 * That one link goes to `/`, which works for either visitor. Signed in, it is
 * the desk. Signed out, the desk's layout redirects to the sign-in page. The
 * page does not need to know which, and deliberately does not look.
 */
export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center px-5 py-12">
      <div className="w-full max-w-[23rem]">
        <header>
          <p className="tabular text-[11.5px] tracking-[0.02em] text-subtle">404</p>
          <h1 className="mt-1.5 text-[27px] font-semibold tracking-[-0.03em] text-fg">
            Nothing at this address
          </h1>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            This page does not exist. The link may be out of date, or the address may have been
            mistyped.
          </p>
        </header>

        <Link
          href="/"
          className="mt-6 inline-flex h-8.5 items-center justify-center rounded-lg border border-transparent bg-accent-fill px-3 text-[12.5px] font-medium text-accent-fill-fg transition hover:brightness-115 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Go to the desk
        </Link>

        <div className="mt-7 border-t border-line pt-5">
          <InlineNote tone="paper">
            <span>
              <PaperBadge compact className="mr-1.5 align-middle" />
              Simulated trading. No order placed here reaches a broker.
            </span>
          </InlineNote>
        </div>
      </div>
    </div>
  );
}
