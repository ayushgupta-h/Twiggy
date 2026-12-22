import { describe, expect, it } from "vitest";
import {
  extractBearerToken,
  generateBearerToken,
  hashPassword,
  hashToken,
  TOKEN_COOKIE_NAME,
  verifyPassword,
} from "@/src/domain/auth";

describe("auth utilities", () => {
  it("hashes and verifies passwords with scrypt timing-safe check", () => {
    const hashed = hashPassword("super-secret-pass");
    expect(hashed).not.toContain("super-secret-pass");
    expect(verifyPassword("super-secret-pass", hashed)).toBe(true);
    expect(verifyPassword("wrong-pass", hashed)).toBe(false);
    expect(verifyPassword("super-secret-pass", "malformed")).toBe(false);
  });

  it("generates opaque bearer tokens with deterministic SHA-256 hashes", () => {
    const { rawToken, tokenHash } = generateBearerToken("twg");
    expect(rawToken.startsWith("twg_")).toBe(true);
    expect(rawToken.length).toBeGreaterThan(40);
    expect(hashToken(rawToken)).toBe(tokenHash);
    expect(hashToken(rawToken)).not.toBe(rawToken);
  });

  it("extracts bearer token from Authorization header before cookie", () => {
    const reqWithBoth = new Request("http://localhost:3000/api/auth/me", {
      headers: {
        Authorization: "Bearer header_token_123",
        cookie: `${TOKEN_COOKIE_NAME}=cookie_token_456`,
      },
    });
    expect(extractBearerToken(reqWithBoth)).toBe("header_token_123");

    const reqWithCookieOnly = new Request("http://localhost:3000/api/auth/me", {
      headers: {
        cookie: `foo=bar; ${TOKEN_COOKIE_NAME}=cookie_token_456`,
      },
    });
    expect(extractBearerToken(reqWithCookieOnly)).toBe("cookie_token_456");

    const reqEmpty = new Request("http://localhost:3000/api/auth/me");
    expect(extractBearerToken(reqEmpty)).toBeNull();
  });
});
