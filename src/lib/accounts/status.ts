import type { ConnectionStatus } from "../types";

/**
 * How an account's status is worded on screen.
 *
 * The stored value is `Connected` / `Delayed` / `Disconnected`, which is what
 * a broker adapter would one day report. Printed raw next to the broker's name
 * and a server string, "Connected" reads as a live link to that broker — and
 * an operator reasonably concluded the desk was placing orders in their real
 * account and went looking for them there.
 *
 * Nothing in this build connects to a broker. The status describes the
 * simulated price feed and nothing else, so that is what it says.
 */
export const ACCOUNT_STATUS_LABEL: Record<ConnectionStatus, string> = {
  Connected: "Feed live",
  Delayed: "Feed delayed",
  Disconnected: "Feed offline",
};

/** One line stating what the broker and server fields on an account are. */
export function notLinkedNote(broker: string): string {
  return `Not linked to ${broker}. Balance, fills and P&L are simulated, and no order reaches a broker.`;
}
