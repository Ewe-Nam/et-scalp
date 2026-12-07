"use client";

import { useEffect, useState } from "react";
import type {
  AccountKind,
  BrokerAccount,
  ComplianceProfile,
  Platform,
  SymbolMapping,
} from "@/lib/types";
import { PLATFORMS } from "@/lib/types";
import { newId, useDesk } from "@/lib/store/useDesk";
import {
  ComplianceProfileStep,
  emptyComplianceProfile,
} from "@/components/compliance/ComplianceProfileStep";
import { SYMBOLS } from "@/lib/mock/symbols";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { Button, IconButton } from "@/components/ui/Button";
import { NumberField, SegmentedControl, SelectField, TextField, Toggle } from "@/components/ui/Field";
import { SectionLabel } from "@/components/ui/Card";
import { PlusIcon, TrashIcon } from "@/components/shell/Icons";

/**
 * Starting points, not settings. Selecting a broker fills in the server and
 * any symbol names we know differ there; both stay editable, because the exact
 * values depend on the individual account.
 *
 * `server` especially: brokers run many demo servers and number them per
 * registration, so the right name is the one in the account's own platform
 * details, not one we can know here.
 *
 * `symbols` covers only the names that genuinely differ from the canonical
 * ones, and only where the broker documents them. Suffixes vary by account
 * type as well as by broker — Exness appends `m` on Standard, `c` on Standard
 * Cent and nothing on Pro — so a prefill is a reasonable first guess and never
 * a substitute for checking Market Watch.
 */
export const BROKER_PRESETS: Array<{
  value: string;
  label: string;
  server: string;
  /** Canonical symbol -> the broker's own name for it. */
  symbols?: Record<string, string>;
  /** Shown under the server field when this broker is selected. */
  hint?: string;
}> = [
  { value: "FBS", label: "FBS", server: "FBS-Demo-03" },
  { value: "IC Markets", label: "IC Markets", server: "ICMarketsSC-Demo" },
  { value: "Pepperstone", label: "Pepperstone", server: "Pepperstone-Demo01" },
  {
    value: "Exness",
    label: "Exness",
    server: "Exness-MT5Trial9",
    symbols: { XAUUSD: "XAUUSDm" },
    hint: "Exness numbers demo servers per account — copy the exact name from your Personal Area. Standard appends m to symbol names, Standard Cent c, Pro none.",
  },
  {
    value: "XM",
    label: "XM",
    server: "XMGlobal-Demo",
    symbols: { XAUUSD: "GOLD", US30: "US30Cash", NAS100: "US100Cash" },
    hint: "XM calls gold GOLD rather than XAUUSD and suffixes its indices with Cash. Micro and zero accounts add a further suffix.",
  },
  { value: "Custom Broker", label: "Custom broker", server: "custom-bridge.local" },
];

export function emptyAccount(): BrokerAccount {
  return {
    id: newId("acc"),
    kind: "broker",
    providerId: null,
    automationEnabled: false,
    broker: "FBS",
    platform: "MT5",
    label: "",
    mode: "Paper",
    // Connected, because the entry gate refuses an account that is not, and
    // the form no longer offers the operator a way to change it. The field
    // simulates what a broker adapter would report; nothing in this build
    // connects to anything, so asking someone to pick their own connection
    // state was asking them to invent one - and picking the wrong value left
    // an account that silently could not trade.
    status: "Connected",
    server: "FBS-Demo-03",
    accountId: "",
    currency: "USD",
    // Zero, not a round 10,000: a balance nobody entered is a number on
    // screen that looks like a fact and is not one. Zero is not a usable
    // value either, though - percent-risk sizing falls through to the
    // minimum lot and the drawdown and exposure limits read 0% forever - so
    // the form requires one rather than quietly accepting this.
    balance: 0,
    equity: 0,
    freeMargin: 0,
    leverage: 500,
    symbolMap: [{ id: newId("map"), canonical: "XAUUSD", brokerSymbol: "XAUUSDm" }],
    enabled: true,
    lastUpdate: new Date().toISOString(),
    notes: "",
  };
}

/** Phases that mean the account is funded rather than in evaluation. */
const isFundedPhase = (phase: string) => /funded/i.test(phase);

export function AccountEditor({
  open,
  initial,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: BrokerAccount | null;
  onClose: () => void;
  onSave: (account: BrokerAccount) => void;
}) {
  const providers = useDesk((s) => s.providers);
  const [draft, setDraft] = useState<BrokerAccount>(initial ?? emptyAccount());
  const [touched, setTouched] = useState(false);
  const [phaseConfirm, setPhaseConfirm] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(initial ?? emptyAccount());
      setTouched(false);
    }
  }, [open, initial]);

  const patch = (p: Partial<BrokerAccount>) => setDraft((d) => ({ ...d, ...p }));

  const isProp = draft.kind === "prop-firm";
  const profile = draft.compliance;

  const setKind = (kind: AccountKind) => {
    if (kind === "prop-firm") {
      const provider = providers[0];
      if (!provider) return;
      patch({
        kind,
        providerId: provider.id,
        broker: provider.name,
        // A new prop-firm account is never pre-approved.
        automationEnabled: false,
        compliance: draft.compliance ?? {
          ...emptyComplianceProfile(provider),
          platform: draft.platform,
        },
      });
    } else {
      patch({ kind, providerId: null, compliance: undefined });
    }
  };

  const patchProfile = (p: Partial<ComplianceProfile>) => {
    if (!profile) return;
    const next: ComplianceProfile = { ...profile, ...p };
    // Editing the substance of a reviewed profile sends it back for review.
    const substantive =
      p.program !== undefined ||
      p.phase !== undefined ||
      p.accountSize !== undefined ||
      p.platform !== undefined ||
      p.region !== undefined ||
      p.eaAddon !== undefined ||
      p.vpsAddon !== undefined;
    if (substantive && p.reviewState === undefined && profile.reviewState === "configured-eligible") {
      next.reviewState = "review-required";
    }
    if (p.rulesConfirmed === false) next.reviewState = "review-required";
    patch({ compliance: next });
  };

  const profileIncomplete = (pr: ComplianceProfile) =>
    !pr.program ||
    !pr.phase ||
    !pr.accountSize ||
    !pr.region ||
    !pr.ruleSourceRef.trim() ||
    !pr.lastVerified;

  const commit = () => {
    // Equity and free margin follow the balance on a fresh paper account.
    // They diverge the moment a position is open, which the engine works out
    // for itself - there was never anything for the operator to tell us here,
    // and two more fields asking for the same number three ways invited
    // three numbers that disagreed.
    onSave({ ...draft, equity: draft.balance, freeMargin: draft.balance });
    onClose();
  };

  const labelError = touched && !draft.label.trim() ? "An account label is required." : undefined;
  const idError =
    touched && !/^\d{4,12}$/.test(draft.accountId)
      ? "Enter a 4–12 digit mock account number."
      : undefined;
  const mappingError = draft.symbolMap.some((m) => !m.canonical.trim() || !m.brokerSymbol.trim())
    ? "Every symbol mapping needs both a desk symbol and a broker symbol."
    : undefined;
  // Required rather than defaulted. A balance nobody entered is a number on
  // screen that looks like a fact, and this one decides the size of every
  // trade the bot takes.
  const balanceError =
    touched && !(draft.balance > 0)
      ? "Enter the balance the simulation should start from."
      : undefined;
  const leverageError = draft.leverage < 1 ? "Leverage must be at least 1." : undefined;
  const invalid =
    !draft.label.trim() ||
    !/^\d{4,12}$/.test(draft.accountId) ||
    !!mappingError ||
    !(draft.balance > 0) ||
    !!leverageError ||
    (isProp && (!profile || profileIncomplete(profile)));

  /** Moving an existing account from evaluation to funded is confirmed explicitly. */
  const needsPhaseConfirm =
    isProp &&
    !!initial?.compliance &&
    !!profile &&
    !isFundedPhase(initial.compliance.phase) &&
    isFundedPhase(profile.phase);

  const updateMapping = (id: string, p: Partial<SymbolMapping>) =>
    patch({ symbolMap: draft.symbolMap.map((m) => (m.id === id ? { ...m, ...p } : m)) });

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="lg"
      title={initial ? "Edit account" : "Add account"}
      description="Details for a simulated broker account. No password or API secret is requested."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              setTouched(true);
              if (invalid) return;
              if (needsPhaseConfirm) {
                setPhaseConfirm(true);
                return;
              }
              commit();
            }}
          >
            {initial ? "Save changes" : "Add account"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-col gap-1">
          <span className="text-[11.5px] font-medium text-muted">Account type</span>
          <SegmentedControl<AccountKind>
            value={draft.kind}
            onChange={setKind}
            options={[
              { value: "broker", label: "Standard broker account" },
              { value: "prop-firm", label: "Prop-firm account" },
            ]}
          />
          <p className="text-[11px] text-subtle">
            Prop-firm accounts add a compliance profile that you maintain and review yourself.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Broker"
            value={draft.broker}
            onValueChange={(broker) => {
              const preset = BROKER_PRESETS.find((b) => b.value === broker);
              // Rows the new broker has a documented name for are rewritten;
              // every other row is left as the operator set it, so switching
              // broker cannot quietly discard a mapping they typed themselves.
              const symbols = preset?.symbols;
              patch({
                broker,
                server: preset?.server ?? draft.server,
                symbolMap: symbols
                  ? draft.symbolMap.map((m) =>
                      symbols[m.canonical]
                        ? { ...m, brokerSymbol: symbols[m.canonical] }
                        : m,
                    )
                  : draft.symbolMap,
              });
            }}
            options={BROKER_PRESETS.map((b) => ({ value: b.value, label: b.label }))}
          />
          <TextField
            label="Account label"
            value={draft.label}
            onValueChange={(label) => patch({ label })}
            placeholder="e.g. FBS Scalp Cent"
            error={labelError}
          />
          <SelectField
            label="Platform"
            value={draft.platform}
            onValueChange={(v) => {
              const platform = v as Platform;
              patch({
                platform,
                compliance: draft.compliance ? { ...draft.compliance, platform } : undefined,
              });
            }}
            options={PLATFORMS.map((x) => ({ value: x, label: x }))}
          />
          <TextField
            label="Account number"
            value={draft.accountId}
            onValueChange={(accountId) => patch({ accountId: accountId.replace(/\D/g, "") })}
            placeholder="10294817"
            hint="Masked everywhere by default. Mock identifier only."
            error={idError}
            inputMode="numeric"
          />
          <SelectField
            label="Currency"
            value={draft.currency}
            onValueChange={(currency) => patch({ currency })}
            options={["USD", "EUR", "GBP"].map((c) => ({ value: c, label: c }))}
          />
        </div>

        {isProp && profile ? (
          <ComplianceProfileStep
            providers={providers}
            providerId={draft.providerId ?? providers[0]?.id ?? ""}
            onProviderChange={(providerId) => {
              const provider = providers.find((x) => x.id === providerId);
              patch({
                providerId,
                broker: provider?.name ?? draft.broker,
                compliance: { ...profile, providerId, reviewState: "review-required" },
              });
            }}
            profile={profile}
            onChange={patchProfile}
            platform={draft.platform}
            onPlatformChange={(platform) => patch({ platform })}
            showErrors={touched}
          />
        ) : null}

        {/*
          Balance stays, and is required, because three things divide by it:
          percent-risk sizing, the drawdown limit and the exposure cap. Left at
          zero the sizing falls through to the 0.01 minimum lot and all three
          limits read 0% forever - a desk that looks protected, trading the
          smallest size it can, with nothing able to stop it. A connected
          account would report this; nothing in this build connects to
          anything, so it is asked for once here.
        */}
        <NumberField
          label="Starting balance"
          value={draft.balance}
          onValueChange={(balance) => patch({ balance })}
          min={0}
          step={100}
          suffix={draft.currency}
          hint="What the simulation starts with. Risk per trade, the drawdown limit and the exposure cap are all percentages of this."
          error={balanceError}
        />

        {/*
          Everything below is correct by default and almost never edited: the
          broker preset fills the server name and the symbol names, and the
          symbol map only decides which instrument name is DISPLAYED beside a
          price. Nothing here gates an entry. It was sitting in the middle of
          the form, between the fields that do matter and the save button,
          where it read as more work to do.
        */}
        {/*
          Forced open while a mapping is incomplete. That error blocks the save
          button, so leaving it folded away would have produced the worst kind
          of form: a button that does nothing, with the reason hidden one
          click out of sight.
        */}
        <details
          open={advancedOpen || !!mappingError || !!leverageError}
          onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
          className="group rounded-lg border border-line bg-surface-2/40"
        >
          <summary className="cursor-pointer list-none px-3 py-2 text-[11.5px] font-medium text-muted hover:text-fg">
            <span className="inline-block w-3 transition group-open:rotate-90">›</span>
            Leverage, server and symbol names
            <span className="ml-1 font-normal text-subtle">
              — set from the broker you picked; change only if yours differ
            </span>
          </summary>

          <div className="space-y-4 border-t border-line px-3 py-3">
            {/*
              Leverage is the broker's, not the operator's: it comes with the
              account and is never chosen on this form. It is still here
              because the margin an open position commits is derived from it,
              and that is what the exposure caps measure - so it needs a value,
              not a question.
            */}
            <NumberField
              label="Leverage"
              value={draft.leverage}
              onValueChange={(leverage) => patch({ leverage })}
              min={1}
              max={2000}
              step={50}
              suffix=": 1"
              hint="Your broker sets this. It decides the margin an open position commits, which is what the exposure caps are measured against."
              error={leverageError}
            />
            <TextField
              label="Server name"
              value={draft.server}
              onValueChange={(server) => patch({ server })}
              placeholder="Broker-Demo-01"
              hint={
                BROKER_PRESETS.find((b) => b.value === draft.broker)?.hint ??
                "Taken from your platform's account details."
              }
            />

            <div>
              <div className="mb-2 flex items-center justify-between">
                <SectionLabel>Symbol mapping</SectionLabel>
                <Button
                  size="sm"
                  icon={<PlusIcon className="h-3.5 w-3.5" />}
                  onClick={() =>
                    patch({
                      symbolMap: [
                        ...draft.symbolMap,
                        { id: newId("map"), canonical: "EURUSD", brokerSymbol: "EURUSD" },
                      ],
                    })
                  }
                >
                  Add mapping
                </Button>
              </div>
              <p className="mb-2 text-[11px] text-subtle">
                Maps the desk&apos;s canonical symbol to this broker&apos;s instrument name, e.g. XAUUSD
                → XAUUSDm.
              </p>
              <div className="space-y-2">
                {draft.symbolMap.map((m) => (
                  <div key={m.id} className="flex items-end gap-2">
                    <SelectField
                      className="flex-1"
                      label="Desk symbol"
                      value={m.canonical}
                      onValueChange={(canonical) => updateMapping(m.id, { canonical })}
                      options={SYMBOLS.map((s) => ({ value: s.canonical, label: s.canonical }))}
                    />
                    <span className="pb-2 text-subtle">→</span>
                    <TextField
                      className="flex-1"
                      label="Broker symbol"
                      value={m.brokerSymbol}
                      onValueChange={(brokerSymbol) => updateMapping(m.id, { brokerSymbol })}
                      placeholder="XAUUSDm"
                    />
                    <IconButton
                      label="Remove mapping"
                      className="mb-0.5"
                      disabled={draft.symbolMap.length === 1}
                      onClick={() => patch({ symbolMap: draft.symbolMap.filter((x) => x.id !== m.id) })}
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                ))}
              </div>
              {mappingError ? <p className="mt-1.5 text-[11px] text-short">{mappingError}</p> : null}
            </div>
          </div>
        </details>

        <TextField
          label="Notes"
          value={draft.notes ?? ""}
          onValueChange={(notes) => patch({ notes })}
          placeholder="What this account is used for"
        />

        <Toggle
          checked={draft.enabled}
          onCheckedChange={(enabled) => patch({ enabled })}
          label="Account enabled"
          description="Disabled accounts are excluded from simulated activity and from the pre-flight checklist."
        />
      </div>

      <ConfirmDialog
        open={phaseConfirm}
        onClose={() => setPhaseConfirm(false)}
        onConfirm={() => {
          setPhaseConfirm(false);
          commit();
        }}
        tone="warn"
        title="Change this account from evaluation to funded?"
        confirmLabel="Change phase"
        description={`Changing ${draft.label || "this account"} from "${
          initial?.compliance?.phase ?? ""
        }" to "${profile?.phase ?? ""}".`}
        details={
          <p>
            Funded accounts are often governed by different rules. This account stays under
            compliance review until you verify the funded rules with the provider and confirm them
            here. Nothing in this release reaches a broker.
          </p>
        }
      />
    </Modal>
  );
}
