import { createHmac, timingSafeEqual } from "node:crypto";

export interface JwtPayload {
  sub?: string;
  role?: string;
  iat: number;
  exp: number;
  [key: string]: unknown;
}

export interface SignJwtOptions {
  expiresInSec?: number;
  nowSec?: number;
}

export interface VerifyJwtOptions {
  nowSec?: number;
}

export type JwtVerifyResult =
  | { valid: true; payload: JwtPayload }
  | { valid: false; reason: string };

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padLength = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padLength), "base64");
}

function computeHmacSignature(signingInput: string, secret: string): string {
  const digest = createHmac("sha256", secret).update(signingInput).digest();
  return base64UrlEncode(digest);
}

/**
 * Signs a JSON payload as a compact HS256 JWT using Node crypto (zero external deps).
 */
export function signJwt(
  claims: Record<string, unknown>,
  secret: string,
  options: SignJwtOptions = {},
): string {
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const expiresInSec = options.expiresInSec ?? 3600;

  const header = { alg: "HS256", typ: "JWT" };
  const payload: JwtPayload = {
    ...claims,
    iat: nowSec,
    exp: nowSec + expiresInSec,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = computeHmacSignature(signingInput, secret);

  return `${signingInput}.${signature}`;
}

/**
 * Verifies an HS256 JWT signature (constant-time) and validates expiration (`exp`).
 */
export function verifyJwt(
  token: string,
  secret: string,
  options: VerifyJwtOptions = {},
): JwtVerifyResult {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return { valid: false, reason: "Malformed JWT structure" };
  }

  const [encodedHeader, encodedPayload, providedSignature] = parts;
  if (!encodedHeader || !encodedPayload || !providedSignature) {
    return { valid: false, reason: "Empty JWT segment" };
  }

  let header: { alg?: string; typ?: string };
  try {
    header = JSON.parse(base64UrlDecode(encodedHeader).toString("utf8")) as {
      alg?: string;
      typ?: string;
    };
  } catch {
    return { valid: false, reason: "Invalid JWT header encoding" };
  }

  if (header.alg !== "HS256") {
    return { valid: false, reason: "Unsupported JWT algorithm" };
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const expectedSignature = computeHmacSignature(signingInput, secret);

  const providedBuf = Buffer.from(providedSignature, "utf8");
  const expectedBuf = Buffer.from(expectedSignature, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: "Invalid JWT signature" };
  }

  let payload: JwtPayload;
  try {
    payload = JSON.parse(
      base64UrlDecode(encodedPayload).toString("utf8"),
    ) as JwtPayload;
  } catch {
    return { valid: false, reason: "Invalid JWT payload encoding" };
  }

  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return { valid: false, reason: "Missing numeric exp claim" };
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (nowSec >= payload.exp) {
    return { valid: false, reason: "JWT has expired" };
  }

  return { valid: true, payload };
}

export function extractBearerToken(
  authorizationHeader: string | undefined,
): string | null {
  if (!authorizationHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  return match?.[1]?.trim() ?? null;
}
