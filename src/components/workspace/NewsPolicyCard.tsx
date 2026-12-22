"use client";

import { useState } from "react";
import { useDesk } from "@/lib/store/useDesk";
import {
  PROPOSED_NEWS_POLICY,
  readPolicy,
  type NewsPolicy,
  type NewsStatus,
} from "@/lib/news/calendar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { NumberField, SelectField, TextField, Toggle } from "@/components/ui/Field";
import { InlineNote } from "@/components/ui/Misc";

const PROBLEM: Record<NonNullable<NewsStatus["problem"]>, string> = {
  "news-feed-unavailable": "No economic calendar is available.",
  "news-feed-stale": "The economic calendar is out of date.",
  "news-data-invalid": "The calendar provider's answer, or the saved policy, could not be read.",
  "news-coverage-incomplete": "The economic calendar does not cover the current time, or has days missing.",
};

const FAILURE: Record<NonNullable<NewsStatus["failure"]>, string> = {
  "not-configured": "No provider credentials are set on the server.",
  unauthorized: "The provider refused the desk's credentials.",
  "rate-limited": "The provider is limiting requests.",
  timeout: "The provider did not answer in time.",
  unavailable: "The provider could not be reached.",
  invalid: "",
  incomplete: "",
};

const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** Off, working, or refusing entries: three different things, said differently. */
function Status({ blackout, news }: { blackout: boolean; news: NewsStatus | null | undefined }) {
  if (!blackout) {
    return (
      <InlineNote tone="warn">
        News blackout is off for this profile. Its entries have no protection from scheduled news.
      </InlineNote>
    );
  }
  if (!news) {
    return (
      <InlineNote>
        The calendar is checked while an account with news blackout on is running. None is.
      </InlineNote>
    );
  }
  if (news.problem) {
    return (
      <InlineNote tone="short">
        {PROBLEM[news.problem]} {news.failure ? FAILURE[news.failure] : ""} No new entries are taken
        until this is fixed. Open positions are still managed.
      </InlineNote>
    );
  }
  return (
    <InlineNote>
      Calendar from {news.provider}, read {news.fetchedAt === null ? "at an unknown time" : utc(news.fetchedAt)}.{" "}
      {news.next
        ? `Next event that matters: ${news.next.title}${news.next.currency ? ` (${news.next.currency})` : ""}, ${utc(news.next.scheduledAt)}.`
        : "No event that matters is ahead in the days it covers."}
      {news.failure ? ` The latest refresh failed. ${FAILURE[news.failure]}` : ""}
    </InlineNote>
  );
}

export function NewsPolicyCard({ symbols, blackout }: { symbols: string[]; blackout: boolean }) {
  const stored = useDesk((s) => s.newsPolicy);
  const news = useDesk((s) => s.news);
  const policy = stored ?? PROPOSED_NEWS_POLICY;
  return (
    <Card>
      <CardHeader
        title="News blackout policy"
        subtitle="Which scheduled events stop new entries, and for how long. Shared by every account with news blackout on."
        actions={stored ? undefined : <Badge tone="warn">Approved for paper, not validated</Badge>}
      />
      <CardBody className="space-y-3">
        <Status blackout={blackout} news={news} />
        <Editor key={`${policy.version}:${symbols.join()}`} policy={policy} symbols={symbols} />
      </CardBody>
    </Card>
  );
}

function Editor({ policy, symbols }: { policy: NewsPolicy; symbols: string[] }) {
  const save = useDesk((s) => s.setNewsPolicy);
  const [draft, setDraft] = useState(policy);
  const [heeded, setHeeded] = useState<Record<string, string>>(() =>
    Object.fromEntries(symbols.map((s) => [s, (policy.currencies[s] ?? []).join(", ")])),
  );

  const currencies = { ...draft.currencies };
  for (const [symbol, text] of Object.entries(heeded)) {
    const codes = text.toUpperCase().split(/[\s,]+/).filter(Boolean);
    if (codes.length) currencies[symbol] = [...new Set(codes)];
    else delete currencies[symbol];
  }
  const next = { ...draft, currencies };
  const valid = readPolicy(next) !== null;
  const changed = JSON.stringify(next) !== JSON.stringify(policy);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label="Lowest impact that counts"
          value={draft.minImpact}
          onValueChange={(v) => setDraft({ ...draft, minImpact: v as NewsPolicy["minImpact"] })}
          options={[
            { value: "high", label: "High" },
            { value: "medium", label: "Medium" },
            { value: "low", label: "Low" },
          ]}
        />
        <NumberField
          label="Minutes before"
          value={draft.beforeMinutes}
          min={0}
          max={240}
          onValueChange={(beforeMinutes) => setDraft({ ...draft, beforeMinutes })}
        />
        <NumberField
          label="Minutes after"
          value={draft.afterMinutes}
          min={0}
          max={240}
          onValueChange={(afterMinutes) => setDraft({ ...draft, afterMinutes })}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {symbols.map((symbol) => (
          <TextField
            key={symbol}
            label={`Currencies that matter for ${symbol}`}
            value={heeded[symbol] ?? ""}
            onValueChange={(v) => setHeeded({ ...heeded, [symbol]: v })}
            hint="Three-letter codes. Leave empty to count every currency."
          />
        ))}
      </div>
      <Toggle
        checked={draft.includeUnrated}
        onCheckedChange={(includeUnrated) => setDraft({ ...draft, includeUnrated })}
        label="Count events with no impact rating"
        description="On is the cautious choice: an unrated event could be a large one."
      />
      <div className="flex items-center gap-3">
        <Button
          variant="primary"
          disabled={!valid || !changed}
          onClick={() => save({ ...next })}
        >
          Save policy
        </Button>
        {valid ? null : (
          <span className="text-[11.5px] text-short">
            Use 0 to 240 whole minutes, not both zero, and three-letter currency codes.
          </span>
        )}
      </div>
    </>
  );
}
