import { describe, expect, it } from "vitest";
import { webcrypto } from "node:crypto";
import {
  EMPTY_BODY_HASH,
  base64url,
  importSigningKey,
  sha256Base64url,
  signRequest,
  type SignedPayload,
} from "./sign";

/**
 * Signing is the one piece of this that cannot be checked by reading it.
 *
 * It either produces bytes Exness accepts or it does not, and the only
 * feedback from getting it wrong is `AUTH_INVALID_SIGNATURE` — which says
 * nothing about *which* of the seven payload fields, two encodings or one
 * byte order was the problem. So the contract is pinned here against the
 * portal's published values and against a signature verified with an
 * independent implementation.
 *
 * `crypto` is Node's WebCrypto in these tests. Workers' implementation is the
 * same standard surface; the one divergence that matters — no raw import of
 * Ed25519 private keys — is what `importSigningKey` exists to work around,
 * and it is exercised below in the form Exness actually hands out.
 */

const CRYPTO = webcrypto as unknown as Crypto;
if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: CRYPTO });

const API_KEY = "exnsk-test-example";

/** A keypair in the two shapes the operator can end up holding. */
async function keypair() {
  const pair = (await CRYPTO.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;

  const pkcs8 = new Uint8Array(await CRYPTO.subtle.exportKey("pkcs8", pair.privateKey));
  // The last 32 bytes of the PKCS#8 structure are the seed, which is the
  // first half of what Exness calls the private key.
  const seed = pkcs8.subarray(pkcs8.length - 32);
  const publicRaw = new Uint8Array(await CRYPTO.subtle.exportKey("raw", pair.publicKey));

  const hex = (bytes: Uint8Array) =>
    [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

  return {
    publicKey: pair.publicKey,
    /** 128 hex characters: 32-byte seed followed by the 32-byte public key. */
    exnessHex: hex(seed) + hex(publicRaw),
    pem: `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...pkcs8))}\n-----END PRIVATE KEY-----`,
  };
}

function decodePayload(headers: { "EXN-DATA": string }): SignedPayload {
  const b64 = headers["EXN-DATA"].replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
}

function decodeBytes(value: string): Uint8Array {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

describe("the published constants", () => {
  it("agrees with the portal on the empty body hash", async () => {
    // The portal prints this value. If hashing an empty body did not produce
    // it, every GET we sign would be wrong in the same invisible way.
    expect(await sha256Base64url("")).toBe(EMPTY_BODY_HASH);
  });

  it("encodes base64url without padding", () => {
    expect(base64url(Uint8Array.from([251, 255, 254]))).toBe("-__-");
    expect(base64url(Uint8Array.from([1]))).not.toContain("=");
  });
});

describe("importing the signing key", () => {
  it("accepts the 128-hex key Exness generates", async () => {
    const { exnessHex } = await keypair();
    await expect(importSigningKey(exnessHex)).resolves.toBeDefined();
  });

  it("accepts a PKCS#8 PEM the operator generated themselves", async () => {
    const { pem } = await keypair();
    await expect(importSigningKey(pem)).resolves.toBeDefined();
  });

  it("reaches the same key by either route", async () => {
    const { exnessHex, pem, publicKey } = await keypair();
    const fromHex = await signRequest({
      apiKey: API_KEY,
      key: await importSigningKey(exnessHex),
      method: "GET",
      path: "/v1/trading/accounts/1/snapshot",
      now: 1_773_656_070_123,
    });
    const fromPem = await signRequest({
      apiKey: API_KEY,
      key: await importSigningKey(pem),
      method: "GET",
      path: "/v1/trading/accounts/1/snapshot",
      now: 1_773_656_070_123,
    });

    expect(fromHex["EXN-SIGN"]).toBe(fromPem["EXN-SIGN"]);
    expect(publicKey).toBeDefined();
  });

  it("refuses something that is neither", async () => {
    await expect(importSigningKey("not a key")).rejects.toThrow(/hex/i);
  });

  it("refuses a key of the wrong length", async () => {
    await expect(importSigningKey("ab".repeat(20))).rejects.toThrow(/32 or 64 bytes/);
  });
});

describe("the signed payload", () => {
  it("carries the seven documented fields, and the headers agree with them", async () => {
    const { exnessHex } = await keypair();
    const headers = await signRequest({
      apiKey: API_KEY,
      key: await importSigningKey(exnessHex),
      method: "get",
      path: "/v1/configuration/accounts/123456/account",
      now: 1_773_656_070_123,
    });

    expect(decodePayload(headers)).toEqual({
      api_key: API_KEY,
      idempotency_key: "",
      timestamp: 1_773_656_070_123,
      sign_version: 1,
      method: "GET",
      path: "/v1/configuration/accounts/123456/account",
      body_hash: EMPTY_BODY_HASH,
    });

    // Every header the portal says must match the payload.
    expect(headers["EXN-API-KEY"]).toBe(API_KEY);
    expect(headers["EXN-TIMESTAMP"]).toBe("1773656070123");
    expect(headers["EXN-SIGN-VERSION"]).toBe("1");
    expect(headers["EXN-IDEMPOTENCY-KEY"]).toBe("");
  });

  it("signs the query string exactly as given, without tidying it", async () => {
    // The server verifies against the literal bytes it receives, so a client
    // that sorts or re-encodes signs something that was never sent.
    const { exnessHex } = await keypair();
    const path = "/v1/trading/access-point?account_id=123456";
    const headers = await signRequest({
      apiKey: API_KEY,
      key: await importSigningKey(exnessHex),
      method: "GET",
      path,
    });
    expect(decodePayload(headers).path).toBe(path);
  });

  it("hashes a body when there is one", async () => {
    const { exnessHex } = await keypair();
    const headers = await signRequest({
      apiKey: API_KEY,
      key: await importSigningKey(exnessHex),
      method: "POST",
      path: "/v1/anything",
      idempotencyKey: "order-20260316-0001",
      body: '{"a":1}',
    });
    const payload = decodePayload(headers);

    expect(payload.body_hash).toBe(await sha256Base64url('{"a":1}'));
    expect(payload.body_hash).not.toBe(EMPTY_BODY_HASH);
    expect(payload.idempotency_key).toBe("order-20260316-0001");
  });
});

describe("the signature itself", () => {
  it("verifies against the public key, over the decoded payload bytes", async () => {
    const { exnessHex, publicKey } = await keypair();
    const headers = await signRequest({
      apiKey: API_KEY,
      key: await importSigningKey(exnessHex),
      method: "GET",
      path: "/v1/trading/accounts/123456/snapshot",
    });

    // The portal is specific that EXN-SIGN covers the decoded EXN-DATA bytes
    // rather than the base64url string. Verifying the decoded bytes with an
    // independent implementation is the only way to know we read that right.
    const verified = await CRYPTO.subtle.verify(
      { name: "Ed25519" },
      publicKey,
      decodeBytes(headers["EXN-SIGN"]) as BufferSource,
      decodeBytes(headers["EXN-DATA"]) as BufferSource,
    );
    expect(verified).toBe(true);
  });

  it("does not verify once a single byte of the payload is altered", async () => {
    const { exnessHex, publicKey } = await keypair();
    const headers = await signRequest({
      apiKey: API_KEY,
      key: await importSigningKey(exnessHex),
      method: "GET",
      path: "/v1/trading/accounts/123456/snapshot",
    });

    const tampered = decodeBytes(headers["EXN-DATA"]);
    tampered[tampered.length - 2] ^= 0x01;

    expect(
      await CRYPTO.subtle.verify(
        { name: "Ed25519" },
        publicKey,
        decodeBytes(headers["EXN-SIGN"]) as BufferSource,
        tampered as BufferSource,
      ),
    ).toBe(false);
  });

  it("is different for every request, because the timestamp is", async () => {
    const { exnessHex } = await keypair();
    const key = await importSigningKey(exnessHex);
    const one = await signRequest({ apiKey: API_KEY, key, method: "GET", path: "/x", now: 1 });
    const two = await signRequest({ apiKey: API_KEY, key, method: "GET", path: "/x", now: 2 });
    expect(one["EXN-SIGN"]).not.toBe(two["EXN-SIGN"]);
  });
});
