/**
 * Request signing for the Exness Trader API.
 *
 * Source: the Exness API Developer Portal, `/authentication/request-signing`,
 * and the OpenAPI document at `/openapi/trading.public.yaml` (version 1.0.2,
 * `EXN-SIGN-VERSION: 1`). Every field name and encoding below is from those
 * two, not from how other brokers do it.
 *
 * The shape: six headers travel with every request. `EXN-DATA` is a base64url
 * JSON payload describing the request, and `EXN-SIGN` is an Ed25519 signature
 * over the *decoded* bytes of that payload — the JSON, not the base64url
 * string. Everything the signature covers is therefore visible to the server
 * in `EXN-DATA`, and the signature is what makes it trustworthy.
 *
 * Nothing here can place an order. See `client.ts` for why that is enforced
 * rather than merely intended.
 */

/** The only signature version the API accepts. */
export const SIGN_VERSION = 1;

/**
 * `body_hash` for a request with no body.
 *
 * The portal publishes this constant. It is the SHA-256 of zero bytes
 * (`e3b0c442…b855`) in base64url without padding, which is worth knowing
 * because it means a GET needs no special case — hashing an empty body
 * produces exactly this.
 */
export const EMPTY_BODY_HASH = "47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU";

/** The payload that is signed, with its fields in the documented order. */
export interface SignedPayload {
  api_key: string;
  idempotency_key: string;
  timestamp: number;
  sign_version: number;
  method: string;
  path: string;
  body_hash: string;
}

export interface SignedHeaders {
  "EXN-API-KEY": string;
  "EXN-IDEMPOTENCY-KEY": string;
  "EXN-TIMESTAMP": string;
  "EXN-SIGN-VERSION": string;
  "EXN-DATA": string;
  "EXN-SIGN": string;
}

/** Base64url without padding, which is what every encoded field here uses. */
export function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Base64url(body: string | Uint8Array): Promise<string> {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  // `as BufferSource` because a Uint8Array over a SharedArrayBuffer is not one,
  // and TypeScript cannot tell which this is.
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return base64url(new Uint8Array(digest));
}

/**
 * The DER prefix for a PKCS#8-wrapped Ed25519 private key, followed by the
 * 32-byte seed.
 *
 * Workers' WebCrypto will not import a raw Ed25519 private key, and the key
 * Exness generates is raw: 128 hex characters holding a 32-byte seed followed
 * by the 32-byte public key. Those 16 bytes are the fixed ASN.1 header that
 * turns the seed into the PKCS#8 structure `importKey` does accept. It is
 * constant for every Ed25519 key, so there is nothing to compute.
 */
const PKCS8_ED25519_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
]);

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(clean) || clean.length % 2 !== 0) {
    throw new Error("Ed25519 private key is not valid hex.");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function pemToBytes(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * Imports the operator's signing key, in either of the two forms Exness
 * documents.
 *
 * A PKCS#8 PEM is what `openssl genpkey -algorithm ED25519` writes, and it is
 * the better of the two: the operator generates it themselves and registers
 * only the public half, so the private key is never transmitted to anyone,
 * Exness included. The 128-hex form is what Exness hands back when it
 * generates the key for you, which means it has been over the wire once.
 *
 * Both end up as a non-extractable CryptoKey, so nothing downstream of here
 * can read the key material back out.
 */
export async function importSigningKey(secret: string): Promise<CryptoKey> {
  const trimmed = secret.trim();
  let pkcs8: Uint8Array;

  if (trimmed.includes("BEGIN")) {
    pkcs8 = pemToBytes(trimmed);
  } else {
    const raw = hexToBytes(trimmed);
    // 64 bytes is seed + public key; 32 is the seed alone. Only the seed is
    // needed, and it comes first.
    if (raw.length !== 64 && raw.length !== 32) {
      throw new Error(
        `Ed25519 private key should be 32 or 64 bytes (64 or 128 hex characters), got ${raw.length}.`,
      );
    }
    pkcs8 = new Uint8Array(PKCS8_ED25519_PREFIX.length + 32);
    pkcs8.set(PKCS8_ED25519_PREFIX, 0);
    pkcs8.set(raw.subarray(0, 32), PKCS8_ED25519_PREFIX.length);
  }

  return crypto.subtle.importKey("pkcs8", pkcs8 as BufferSource, { name: "Ed25519" }, false, [
    "sign",
  ]);
}

/**
 * Builds the six headers for one request.
 *
 * `path` must be the path *and query string exactly as it will be sent*. The
 * portal is explicit that the server does not reorder, normalise or re-encode
 * before checking, so a client that tidies the query string signs something
 * the server never sees and gets `AUTH_INVALID_SIGNATURE` for its trouble.
 */
export async function signRequest(options: {
  apiKey: string;
  key: CryptoKey;
  method: string;
  /** Path including the query string, exactly as sent. */
  path: string;
  /** Absent for a GET, which must carry an empty idempotency key. */
  idempotencyKey?: string;
  body?: string;
  /** Injected so a test can pin the timestamp. */
  now?: number;
}): Promise<SignedHeaders> {
  const timestamp = options.now ?? Date.now();
  const bodyHash = options.body ? await sha256Base64url(options.body) : EMPTY_BODY_HASH;

  // Key order matters only for readability — the server parses JSON — but it
  // follows the portal's table so the two can be read side by side.
  const payload: SignedPayload = {
    api_key: options.apiKey,
    idempotency_key: options.idempotencyKey ?? "",
    timestamp,
    sign_version: SIGN_VERSION,
    method: options.method.toUpperCase(),
    path: options.path,
    body_hash: bodyHash,
  };

  // Signed and encoded from one byte array, so the signature cannot drift from
  // what EXN-DATA actually carries.
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const signature = await crypto.subtle.sign(
    { name: "Ed25519" },
    options.key,
    payloadBytes as BufferSource,
  );

  return {
    "EXN-API-KEY": options.apiKey,
    "EXN-IDEMPOTENCY-KEY": payload.idempotency_key,
    "EXN-TIMESTAMP": String(timestamp),
    "EXN-SIGN-VERSION": String(SIGN_VERSION),
    "EXN-DATA": base64url(payloadBytes),
    "EXN-SIGN": base64url(new Uint8Array(signature)),
  };
}
