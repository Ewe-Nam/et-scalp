/**
 * Response types for the Exness Trader API, transcribed from the OpenAPI
 * document at `/openapi/trading.public.yaml` (3.1.1, info.version 1.0.2).
 *
 * Only the read side is here. The spec also defines `placePendingOrder`,
 * `modifyOrder`, `cancelPendingOrder`, `openPosition` and `closePosition`;
 * those are deliberately absent, and `client.ts` refuses any method other
 * than GET so their absence is enforced rather than merely observed.
 *
 * Two transcription notes worth keeping:
 *
 * - Money and volumes are *decimal strings*, not numbers — `"1234.56"`. The
 *   spec is consistent about it, and it is the right choice: a balance that
 *   has been through a float is a balance that can be wrong in the last
 *   place. They are kept as strings here and parsed at the edge where a
 *   number is actually needed.
 * - Market data prices (ticks, candle OHLC) are the exception and really are
 *   JSON numbers.
 */

/** A decimal carried as a string: `^[+-]?[0-9]+(?:\.[0-9]+)?$`. */
export type DecimalString = string;

/** An account id: 1–20 digits, as a string. */
export type UInt64String = string;

/** `^[A-Za-z0-9._-]+$`, at most 11 characters. */
export type InstrumentName = string;

export type Direction = "buy" | "sell";
export type OrderType = "market" | "stop" | "limit" | "sltp";
export type OrderState = "pending_new" | "placed" | "filled" | "cancelled" | "rejected";
export type PositionState = "open" | "closed";
export type TradeMode = "enabled" | "trading_disabled";
export type AccountStatus = "active" | "close_only";
export type ExecutionMode = "undefined" | "instant" | "market";

export type OrderReason =
  | "undefined"
  | "sl"
  | "tp"
  | "so"
  | "margin_check_failed"
  | "dealer"
  | "close_by"
  | "stock_split"
  | "trading_server";

export interface ExnessPosition {
  position_id: UInt64String;
  direction: Direction;
  instrument: InstrumentName;
  state: PositionState;
  create_time: string;
  /** Volume remaining, which is not `initial_volume` once partially closed. */
  volume: DecimalString;
  initial_volume?: DecimalString;
  open_price?: DecimalString;
  margin_rate?: DecimalString;
  commission?: DecimalString;
  swap?: DecimalString;
  rollover_time?: string;
}

export interface ExnessOrder {
  order_id: UInt64String;
  order_type: OrderType;
  state: OrderState;
  create_time: string;
  position_id?: UInt64String;
  /**
   * Optional, and genuinely absent on an `sltp` order — the spec says
   * `direction`, `instrument`, `price` and `volume` may all be omitted for
   * one. A stop living at the broker is an order with almost nothing on it.
   */
  direction?: Direction;
  instrument?: InstrumentName;
  price?: DecimalString;
  stop_loss_price?: DecimalString | null;
  take_profit_price?: DecimalString | null;
  update_time?: string;
  volume?: DecimalString;
  reason?: OrderReason;
}

export interface ExnessAccountState {
  balance: DecimalString;
  equity: DecimalString;
  used_margin: DecimalString;
}

/** `GET /v1/trading/accounts/{id}/snapshot`. The truth, per the portal. */
export interface TradingStateSnapshot {
  account_state: ExnessAccountState;
  positions?: ExnessPosition[];
  orders?: ExnessOrder[];
}

export interface ExnessAccountSettings {
  currency: string;
  /** A string in the spec, not a number. */
  leverage: string;
  trade_mode: TradeMode;
  account_status: AccountStatus;
  execution_mode: ExecutionMode;
  margin_call_level?: DecimalString;
  stopout_level?: DecimalString;
}

/** `GET /v1/configuration/accounts/{id}/account`. */
export interface AccountDetailsResponse {
  account_id: UInt64String;
  create_date: string;
  account_name?: string;
  settings?: ExnessAccountSettings;
}

/** `GET /v1/configuration/accounts/{id}/instruments`. */
export interface InstrumentNameListResponse {
  instruments?: InstrumentName[];
}

export interface RateLimit {
  limit: number;
  window_seconds: number;
}

export interface RestMethodLimit {
  api_operation_id: string;
  http_method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE";
  path: string;
  rate_limit: RateLimit;
}

/**
 * `GET /v1/configuration/accounts/{id}/limits`.
 *
 * Only the REST half is transcribed. The WebSocket limits are a larger shape
 * (token buckets, strikes) and belong with the socket, which this phase does
 * not open. The portal is firm that limits must be read rather than assumed —
 * "Do not hardcode limits" — and that this endpoint does not report remaining
 * quota, only the ceiling.
 */
export interface LimitsResponse {
  limits: {
    rest: {
      global_account_rate: RateLimit;
      methods: RestMethodLimit[];
    };
    websocket?: unknown;
  };
}

/** `GET /v1/trading/access-point?account_id=…` on the gateway host. */
export interface AccessPointResponse {
  access_point: string;
  account_id: UInt64String;
}
