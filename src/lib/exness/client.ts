/**
 * A read-only client for the Exness Trader API.
 *
 * Phase B of `LIVE-EXECUTION-SCOPE.md`: read the live account and show it
 * beside the simulation. Place nothing.
 *
 * "Place nothing" is structural here rather than a matter of intention. The
 * one request function takes no method at all and hard-codes GET, the types
 * in `types.ts` cover only read responses, and no order path is written down
 * anywhere in this directory. Adding live execution has to be a deliberate act that edits this
 * file, not an oversight that slips past a code review — which matters,
 * because the key this runs with is also capable of being the wrong kind of
 * key, and the desk should not depend on the operator having scoped it right.
 */

import { importSigningKey, signRequest } from "./sign";
import type {
  AccessPointResponse,
  AccountDetailsResponse,
  InstrumentNameListResponse,
  LimitsResponse,
  TradingStateSnapshot,
} from "./types";

export interface ExnessCredentials {
  /** The `exnsk-…` identifier, which is not the public key. */
  apiKey: string;
  /** PKCS#8 PEM, or the 128-hex key Exness generates. */
  privateKey: string;
  /** From the DNS widget in Key Management. Not the account access point. */
  gatewayHost: string;
  accountId: string;
}

export type ExnessFailure =
  | { kind: "not-configured" }
  | { kind: "auth"; status: number; code?: string; message: string }
  | { kind: "rate-limited"; retryAfterSeconds: number | null }
  | { kind: "unavailable"; status: number; message: string }
  | { kind: "network"; message: string };

export type ExnessResult<T> = { ok: true; value: T } | { ok: false; failure: ExnessFailure };

/** The four values, when they are set. All optional, because usually none is. */
interface ExnessEnv {
  EXNESS_API_KEY?: string;
  EXNESS_PRIVATE_KEY?: string;
  EXNESS_GATEWAY_HOST?: string;
  EXNESS_ACCOUNT_ID?: string;
}

/**
 * Reads the credentials from the environment, or reports that none are set.
 *
 * Typed against its own interface rather than `Env`, because these four are
 * not declared in `cloudflare.config.ts`. That is deliberate and explained
 * there: a declared secret is a *required* one, and the deploy refuses to
 * go out while a declared secret is unset — so declaring credentials nobody
 * holds yet would block every deploy of everything else.
 *
 * Partial credentials count as none. Three of four set is a misconfiguration,
 * and it should read as "not connected" rather than fail later inside a
 * signature.
 */
export function credentialsFrom(env: unknown): ExnessCredentials | null {
  const { EXNESS_API_KEY, EXNESS_PRIVATE_KEY, EXNESS_GATEWAY_HOST, EXNESS_ACCOUNT_ID } =
    (env ?? {}) as ExnessEnv;
  if (!EXNESS_API_KEY || !EXNESS_PRIVATE_KEY || !EXNESS_GATEWAY_HOST || !EXNESS_ACCOUNT_ID) {
    return null;
  }
  return {
    apiKey: EXNESS_API_KEY,
    privateKey: EXNESS_PRIVATE_KEY,
    gatewayHost: EXNESS_GATEWAY_HOST,
    accountId: EXNESS_ACCOUNT_ID,
  };
}

function describeFailure(status: number, retryAfter: string | null, body: string): ExnessFailure {
  if (status === 401 || status === 403) {
    // 1000 invalid key, 1001 invalid signature, 1002 permission denied. The
    // third is the interesting one here: it is what a correctly signed request
    // gets when the key does not carry the scope, which is how a read-only
    // key is confirmed to be read-only.
    const code = /AUTH_[A-Z_]+/.exec(body)?.[0];
    return {
      kind: "auth",
      status,
      code,
      message:
        code === "AUTH_PERMISSION_DENIED"
          ? "The key is valid but lacks the scope for this request."
          : code === "AUTH_INVALID_SIGNATURE"
            ? "The signature was rejected. Check the system clock and that the path is signed exactly as sent."
            : "The API key was rejected. Check that it exists, has not expired, and that this IP is allowed.",
    };
  }
  if (status === 429) {
    const seconds = retryAfter ? Number.parseInt(retryAfter, 10) : NaN;
    return { kind: "rate-limited", retryAfterSeconds: Number.isFinite(seconds) ? seconds : null };
  }
  return { kind: "unavailable", status, message: body.slice(0, 300) };
}

/**
 * One signed GET.
 *
 * `path` carries its own query string and is signed exactly as given, because
 * the server verifies against the literal bytes it receives.
 */
async function get<T>(
  host: string,
  path: string,
  credentials: ExnessCredentials,
  key: CryptoKey,
  signal?: AbortSignal,
): Promise<ExnessResult<T>> {
  const headers = await signRequest({
    apiKey: credentials.apiKey,
    key,
    method: "GET",
    path,
  });

  try {
    const response = await fetch(`${host.replace(/\/+$/, "")}${path}`, {
      method: "GET",
      headers: { ...headers, accept: "application/json" },
      signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        failure: describeFailure(
          response.status,
          response.headers.get("retry-after"),
          await response.text().catch(() => ""),
        ),
      };
    }
    return { ok: true, value: (await response.json()) as T };
  } catch (error) {
    return {
      ok: false,
      failure: { kind: "network", message: error instanceof Error ? error.message : String(error) },
    };
  }
}

/**
 * The read-only surface, with the access point resolved once and held.
 *
 * Discovery is rate limited and the portal says in as many words to cache the
 * result, so this object is the cache: build one, keep it for as long as the
 * Durable Object lives, and the gateway is touched once rather than per call.
 */
export class ExnessReader {
  private key: CryptoKey | null = null;
  private accessPoint: string | null = null;

  constructor(private readonly credentials: ExnessCredentials) {}

  private async signingKey(): Promise<CryptoKey> {
    this.key ??= await importSigningKey(this.credentials.privateKey);
    return this.key;
  }

  /** The per-account host that serves everything except discovery itself. */
  async resolveAccessPoint(signal?: AbortSignal): Promise<ExnessResult<string>> {
    if (this.accessPoint) return { ok: true, value: this.accessPoint };

    const key = await this.signingKey();
    const path = `/v1/trading/access-point?account_id=${encodeURIComponent(this.credentials.accountId)}`;
    const result = await get<AccessPointResponse>(
      this.credentials.gatewayHost,
      path,
      this.credentials,
      key,
      signal,
    );
    if (!result.ok) return result;

    this.accessPoint = result.value.access_point;
    return { ok: true, value: this.accessPoint };
  }

  private async call<T>(suffix: string, signal?: AbortSignal): Promise<ExnessResult<T>> {
    const host = await this.resolveAccessPoint(signal);
    if (!host.ok) return host;
    const key = await this.signingKey();
    return get<T>(host.value, suffix, this.credentials, key, signal);
  }

  /** Balance, equity, used margin, open positions and resting orders. */
  snapshot(signal?: AbortSignal): Promise<ExnessResult<TradingStateSnapshot>> {
    return this.call(`/v1/trading/accounts/${this.credentials.accountId}/snapshot`, signal);
  }

  /** Currency, leverage, and whether the account may trade at all. */
  account(signal?: AbortSignal): Promise<ExnessResult<AccountDetailsResponse>> {
    return this.call(`/v1/configuration/accounts/${this.credentials.accountId}/account`, signal);
  }

  /**
   * What this account may trade. Worth reading early: the portal states that
   * stocks and indices are not supported by the Trading API at all, so the
   * desk's US30 and NAS100 will not be in this list.
   */
  instruments(signal?: AbortSignal): Promise<ExnessResult<InstrumentNameListResponse>> {
    return this.call(
      `/v1/configuration/accounts/${this.credentials.accountId}/instruments`,
      signal,
    );
  }

  /** Read at startup rather than discovered through 429s. */
  limits(signal?: AbortSignal): Promise<ExnessResult<LimitsResponse>> {
    return this.call(`/v1/configuration/accounts/${this.credentials.accountId}/limits`, signal);
  }
}
