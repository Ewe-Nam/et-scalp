"use client";

import { useState } from "react";
import { MIN_POSITION_LOTS, positionSizeProblem, stopLossProblem } from "@/lib/desk/position-size";
import { price } from "@/lib/format";
import { symbolMeta } from "@/lib/mock/symbols";
import type { SimulatedPosition } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { NumberField } from "@/components/ui/Field";
import { InlineNote } from "@/components/ui/Misc";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";

export type PositionPatch = { stopLoss?: number; lots?: number };

/**
 * What the two boxes ask for.
 *
 * Each is sent only when the operator changed it, and only when it is valid.
 * A size on its own then leaves the stop to the desk, which may have trailed it
 * since the dialog opened. An empty stop box is never a request to remove one.
 */
export function planEdit(
  position: Pick<SimulatedPosition, "direction" | "status" | "entryPrice" | "currentPrice" | "stopLoss" | "lots">,
  stopLoss: number,
  lots: number,
): { patch: PositionPatch; invalidStop: boolean; invalidSize: boolean } {
  const resize = !Object.is(lots, position.lots);
  const invalidSize = resize && positionSizeProblem(lots) !== null;
  // A position with no stop opens on an empty box, which is no change either.
  const restop = !Object.is(stopLoss, position.stopLoss ?? NaN);
  const invalidStop = restop && stopLossProblem(stopLoss, position) !== null;
  return {
    patch: {
      ...(restop && !invalidStop ? { stopLoss } : {}),
      ...(resize && !invalidSize ? { lots } : {}),
    },
    invalidStop,
    invalidSize,
  };
}

interface ModifyViewProps {
  position: SimulatedPosition;
  stopLoss: number;
  lots: number;
  confirming: boolean;
  setStopLoss: (value: number) => void;
  setLots: (value: number) => void;
  setConfirming: (value: boolean) => void;
  onClose: () => void;
  onSave: (patch: PositionPatch) => void;
}

/** The dialog without its state, so every state of it can be tested. */
export function ModifyView({
  position,
  stopLoss,
  lots,
  confirming,
  setStopLoss,
  setLots,
  setConfirming,
  onClose,
  onSave,
}: ModifyViewProps) {
  const digits = symbolMeta(position.symbol).digits > 3 ? 4 : 2;
  const { patch, invalidStop, invalidSize } = planEdit(position, stopLoss, lots);

  return (
    <>
      <Modal
        open={!confirming}
        onClose={onClose}
        width="sm"
        title="Modify simulated position"
        description={`Ticket ${position.ticket} — ${position.symbol}, ${position.unmanaged ? "last valid price" : "currently"} ${price(position.currentPrice, digits)}.`}
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              disabled={invalidStop || invalidSize}
              onClick={() => setConfirming(true)}
            >
              Review change
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <NumberField
            label="Stop loss"
            value={stopLoss}
            onValueChange={setStopLoss}
            strict
            step={Math.pow(10, -digits)}
            error={
              !invalidStop
                ? undefined
                : Number.isNaN(stopLoss)
                  ? `Enter the stop as a price. An open position's stop cannot be removed here. ${
                      position.stopLoss === null ? "Clear the box" : `Put back ${position.stopLoss}`
                    } to leave it alone, or close the position.`
                  : `The stop must sit on the losing side of the ${position.status === "Pending" ? "order's" : "current"} price.`
            }
          />
          <NumberField
            label="Size"
            value={lots}
            onValueChange={setLots}
            strict
            step={0.01}
            suffix="lots"
            hint="Reducing size closes that part at the current price."
            error={
              invalidSize
                ? `Enter the size as a number of at least ${MIN_POSITION_LOTS} lots, for example 0.25. To leave it alone, put back ${position.lots}.`
                : undefined
            }
          />
          <InlineNote tone="paper">
            Modifying a position here only changes local simulated state.
          </InlineNote>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          onSave(patch);
          onClose();
        }}
        title="Apply this modification?"
        description={`${
          patch.stopLoss === undefined
            ? "Stop loss unchanged"
            : `Stop loss ${position.stopLoss === null ? "none" : price(position.stopLoss, digits)} → ${price(patch.stopLoss, digits)}`
        }, ${
          patch.lots === undefined ? "size unchanged" : `size ${position.lots} → ${patch.lots} lots`
        }.`}
        confirmLabel="Apply change"
        tone="warn"
        details="Recorded in the journal as an operator modification. Simulated only."
      />
    </>
  );
}

function ModifyForm({
  position,
  onClose,
  onSave,
}: Pick<ModifyViewProps, "position" | "onClose" | "onSave">) {
  const [stopLoss, setStopLoss] = useState(position.stopLoss ?? NaN);
  const [lots, setLots] = useState(position.lots);
  const [confirming, setConfirming] = useState(false);
  return (
    <ModifyView
      {...{ position, stopLoss, lots, confirming, setStopLoss, setLots, setConfirming, onClose, onSave }}
    />
  );
}

export function ModifyDialog({
  position,
  onClose,
  onSave,
}: Pick<ModifyViewProps, "onClose" | "onSave"> & { position: SimulatedPosition | null }) {
  // Mounted per opening, so the boxes start from the position every time.
  return position ? <ModifyForm key={position.id} {...{ position, onClose, onSave }} /> : null;
}
