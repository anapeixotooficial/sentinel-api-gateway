import { describe, expect, it } from "vitest";
import {
  extractBearerToken,
  signJwt,
  verifyJwt,
} from "../src/middleware/jwt-auth.js";

const TEST_SECRET = "unit-test-fictitious-jwt-secret-key";

describe("HMAC-SHA256 JWT Auth", () => {
  it("signs and verifies a valid token", () => {
    const token = signJwt({ sub: "ana", role: "admin" }, TEST_SECRET, {
      expiresInSec: 300,
      nowSec: 1_700_000_000,
    });

    const result = verifyJwt(token, TEST_SECRET, { nowSec: 1_700_000_100 });
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.payload.sub).toBe("ana");
      expect(result.payload.role).toBe("admin");
      expect(result.payload.exp).toBe(1_700_000_300);
    }
  });

  it("rejects an expired token", () => {
    const token = signJwt({ sub: "ana" }, TEST_SECRET, {
      expiresInSec: 60,
      nowSec: 1_700_000_000,
    });

    const result = verifyJwt(token, TEST_SECRET, { nowSec: 1_700_000_060 });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.reason).toContain("expired");
    }
  });

  it("rejects tampered payload or wrong secret", () => {
    const token = signJwt({ sub: "ana", role: "viewer" }, TEST_SECRET, {
      expiresInSec: 300,
      nowSec: 1_700_000_000,
    });

    const wrongSecret = verifyJwt(token, "another-fictitious-secret-key", {
      nowSec: 1_700_000_010,
    });
    expect(wrongSecret.valid).toBe(false);

    const parts = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ sub: "ana", role: "admin", iat: 1_700_000_000, exp: 1_700_000_300 }),
    )
      .toString("base64url");
    const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
    expect(verifyJwt(tampered, TEST_SECRET, { nowSec: 1_700_000_010 }).valid).toBe(false);
  });

  it("rejects malformed tokens and extracts Bearer header safely", () => {
    expect(verifyJwt("not.a.valid.jwt.here", TEST_SECRET).valid).toBe(false);
    expect(extractBearerToken(undefined)).toBeNull();
    expect(extractBearerToken("Basic abc")).toBeNull();
    expect(extractBearerToken("Bearer my.jwt.token")).toBe("my.jwt.token");
  });
});
