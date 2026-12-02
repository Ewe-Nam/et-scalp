"use client";

import type {
  AddonState,
  ComplianceProfile,
  ComplianceReviewState,
  Platform,
  ProviderPolicy,
} from "@/lib/types";
import { PLATFORMS } from "@/lib/types";
import {
  FUNDEDNEXT_DISCLAIMER,
  PROP_FIRM_DISCLAIMER,
  automationLabel,
} from "@/lib/compliance/providers";
import { SectionLabel } from "@/components/ui/Card";
import { InlineNote } from "@/components/ui/Misc";
import { Badge } from "@/components/ui/Badge";
import { NumberField, SegmentedControl, SelectField, TextField, Toggle } from "@/components/ui/Field";

const ADDON_OPTIONS: Array<{ value: AddonState; label: string }> = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "unknown", label: "Unknown" },
];

export function emptyComplianceProfile(provider: ProviderPolicy): ComplianceProfile {
  return {
    providerId: provider.id,
    program: "",
    phase: "",
    accountSize: provider.accountSizes[0] ?? 0,
    platform: "MT5",
    region: "",
    eaAddon: "unknown",
    vpsAddon: "unknown",
    rulesConfirmed: false,
    lastVerified: null,
    ruleSourceRef: "",
    // Never pre-approve an account.
    reviewState: "review-required",
    notes: "",
  };
}

/**
 * The compliance profile step, shown when creating AND when editing a prop-firm
 * account. Everything here is recorded from the operator; nothing is checked
 * against the provider.
 */
export function ComplianceProfileStep({
  providers,
  providerId,
  onProviderChange,
  profile,
  onChange,
  platform,
  onPlatformChange,
  showErrors,
}: {
  providers: ProviderPolicy[];
  providerId: string;
  onProviderChange: (id: string) => void;
  profile: ComplianceProfile;
  onChange: (patch: Partial<ComplianceProfile>) => void;
  /** The account's platform, kept in step with the profile's. */
  platform: Platform;
  onPlatformChange: (p: Platform) => void;
  showErrors: boolean;
}) {
  const provider = providers.find((p) => p.id === providerId);
  const pol = provider?.platforms[platform];
  const manualOnly = pol?.automation === "manual-only";

  const err = (cond: boolean, message: string) => (showErrors && cond ? message : undefined);

  return (
    <div className="space-y-4 rounded-xl border border-line bg-surface-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionLabel>
          {provider ? `${provider.name} compliance profile` : "Compliance profile"}
        </SectionLabel>
        <Badge tone="warn">Compliance review required by default</Badge>
      </div>

      <InlineNote tone="warn">
        {providerId === "fundednext" ? FUNDEDNEXT_DISCLAIMER : PROP_FIRM_DISCLAIMER}
      </InlineNote>

      <p className="text-[11px] leading-snug text-subtle">
        Sentinel Trade Desk does not provide legal, regulatory, broker or prop-firm compliance
        advice. These fields record what you have entered and confirmed yourself, so you can review
        them later. Rules differ by program, country, account size, platform and add-ons, and they
        change.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Prop-firm provider"
          value={providerId}
          onValueChange={onProviderChange}
          options={providers.map((p) => ({ value: p.id, label: p.name }))}
          hint={provider?.summary}
        />
        <SelectField
          label="Program / account type"
          value={profile.program}
          onValueChange={(program) => onChange({ program })}
          options={[
            { value: "", label: "Select a program…" },
            ...(provider?.programs ?? []).map((p) => ({ value: p, label: p })),
          ]}
          error={err(!profile.program, "Select the program recorded on your account.")}
        />
        <SelectField
          label="Evaluation or funded phase"
          value={profile.phase}
          onValueChange={(phase) => onChange({ phase })}
          options={[
            { value: "", label: "Select a phase…" },
            ...(provider?.phases ?? []).map((p) => ({ value: p, label: p })),
          ]}
          error={err(!profile.phase, "Select the current phase.")}
        />
        <NumberField
          label="Account size"
          value={profile.accountSize}
          onValueChange={(accountSize) => onChange({ accountSize })}
          min={0}
          step={1000}
          suffix="USD"
          hint={
            provider?.accountSizes.length
              ? `Common sizes: ${provider.accountSizes.map((n) => `${n / 1000}K`).join(", ")}`
              : undefined
          }
          error={err(!profile.accountSize, "Enter the account size.")}
        />
        <SelectField
          label="Platform"
          value={platform}
          onValueChange={(p) => {
            onPlatformChange(p as Platform);
            onChange({ platform: p as Platform });
          }}
          options={PLATFORMS.map((p) => ({ value: p, label: p }))}
          hint={automationLabel(pol)}
        />
        <SelectField
          label="Account jurisdiction / region"
          value={profile.region}
          onValueChange={(region) => onChange({ region })}
          options={[
            { value: "", label: "Select a region…" },
            ...(provider?.regions ?? []).map((r) => ({ value: r, label: r })),
          ]}
          error={err(!profile.region, "Select the account's jurisdiction.")}
        />
      </div>

      {manualOnly ? (
        <InlineNote tone="warn">
          {platform} is configured as manual-only for {provider?.name ?? "this provider"}. Simulated
          bot controls stay disabled for this account. Change the platform policy in your rule
          settings only after you have independently verified the provider&apos;s current policy.
        </InlineNote>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <span className="text-[11.5px] font-medium text-muted">EA add-on enabled</span>
          <SegmentedControl<AddonState>
            value={profile.eaAddon}
            onChange={(eaAddon) => onChange({ eaAddon })}
            options={ADDON_OPTIONS}
          />
          <p className="text-[11px] text-subtle">
            Unknown is treated as unconfirmed and keeps the account under review.
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[11.5px] font-medium text-muted">VPS add-on enabled</span>
          <SegmentedControl<AddonState>
            value={profile.vpsAddon}
            onChange={(vpsAddon) => onChange({ vpsAddon })}
            options={ADDON_OPTIONS}
          />
          <p className="text-[11px] text-subtle">
            Used by the VPS / agent health rule.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Official rule source"
          value={profile.ruleSourceRef}
          onValueChange={(ruleSourceRef) => onChange({ ruleSourceRef })}
          placeholder="https://… or support ticket reference"
          hint={provider?.ruleSourceHint}
          error={err(!profile.ruleSourceRef.trim(), "Record where you checked the rules.")}
        />
        <TextField
          label="Last rule verification date"
          type="date"
          value={profile.lastVerified ? profile.lastVerified.slice(0, 10) : ""}
          onValueChange={(v) =>
            onChange({ lastVerified: v ? new Date(`${v}T00:00:00.000Z`).toISOString() : null })
          }
          hint="The day you last checked these rules with the provider."
          error={err(!profile.lastVerified, "Record when you last verified the rules.")}
        />
      </div>

      <Toggle
        checked={profile.rulesConfirmed}
        onCheckedChange={(rulesConfirmed) => onChange({ rulesConfirmed })}
        label="I have checked the provider's current rules myself"
        description="Confirms that the settings above reflect rules you verified directly with the provider, not advice from this application."
      />

      <SelectField
        label="Review state"
        value={profile.reviewState}
        onValueChange={(v) => onChange({ reviewState: v as ComplianceReviewState })}
        options={[
          { value: "review-required", label: "Compliance review required" },
          {
            value: "configured-eligible",
            label: "Configured as eligible — verify current provider rules",
            disabled: !profile.rulesConfirmed,
          },
          { value: "restricted", label: "Restricted — do not automate" },
        ]}
        hint={
          profile.rulesConfirmed
            ? "New accounts always start under review. Change this only once you have finished your own review."
            : "Confirm the rules above before this account can be marked as configured eligible."
        }
      />

      <TextField
        label="Compliance notes"
        value={profile.notes ?? ""}
        onValueChange={(notes) => onChange({ notes })}
        placeholder="Anything you want to remember about this program's rules"
      />
    </div>
  );
}
