/** What the test and the test Worker say to each other. */
export interface HeldPosition {
  account: string;
  pending?: boolean;
  lots?: number;
  stop?: number;
  targets?: { label: string; price: number; closePercent: number; hit: boolean }[];
}
export interface Setup {
  accounts: number;
  positions?: HeldPosition[];
  limits?: Record<string, unknown>;
  /** False hands entries to the built-in strategy path. */
  bound?: boolean;
  /** Set the object's real alarm, this far ahead. */
  alarmInMs?: number;
}
/** One write of the desk's state, as it reached storage. */
export interface Write { keys: string[]; locked: boolean; open: number; pending: number }
export interface DeskView {
  open: number;
  pending: number;
  ledger: number;
  writes: Write[];
  positions: { id: string; accountId: string; status: string; lots: number; openedAt: string }[];
  closed: { accountId: string; exitReason: string; lots: number }[];
  decisions: (string | null)[];
  money: { balance: number; equity: number; peak?: number; worst?: number }[];
}
