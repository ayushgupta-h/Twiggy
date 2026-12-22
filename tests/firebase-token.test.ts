import { afterEach, describe, expect, it } from "vitest";
import {
  extractFirebaseCookie,
  FIREBASE_SESSION_COOKIE_NAME,
  verifyFirebaseIdToken,
} from "@/src/lib/firebase/verify-token";

function toB64Url(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
}

describe("firebase token verifier", () => {
  const originalProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

  afterEach(() => {
    if (originalProjectId === undefined) {
      delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    } else {
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = originalProjectId;
    }
  });

  it("extracts the Firebase session cookie from request headers", () => {
    const req = new Request("http://localhost:3000/api/auth/me", {
      headers: {
        cookie: `foo=bar; ${FIREBASE_SESSION_COOKIE_NAME}=abc%2Edef%2Eghi; baz=1`,
      },
    });
    expect(extractFirebaseCookie(req)).toBe("abc.def.ghi");
  });

  it("returns null when cookie is missing", () => {
    const req = new Request("http://localhost:3000/api/auth/me");
    expect(extractFirebaseCookie(req)).toBeNull();
  });

  it("rejects empty or malformed tokens", async () => {
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "test-project-id";
    expect(await verifyFirebaseIdToken("")).toBeNull();
    expect(await verifyFirebaseIdToken("not-a-jwt")).toBeNull();
    expect(await verifyFirebaseIdToken("a.b")).toBeNull();
  });

  it("rejects tokens with unsupported alg or wrong project aud", async () => {
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "test-project-id";
    const now = Math.floor(Date.now() / 1000);

    const wrongAlg = `${toB64Url({ alg: "HS256", kid: "k1" })}.${toB64Url({
      aud: "test-project-id",
      iss: "https://securetoken.google.com/test-project-id",
      sub: "user-123",
      exp: now + 3600,
      iat: now,
      auth_time: now,
    })}.sig`;
    expect(await verifyFirebaseIdToken(wrongAlg)).toBeNull();

    const wrongAud = `${toB64Url({ alg: "RS256", kid: "k1" })}.${toB64Url({
      aud: "other-project",
      iss: "https://securetoken.google.com/other-project",
      sub: "user-123",
      exp: now + 3600,
      iat: now,
      auth_time: now,
    })}.sig`;
    expect(await verifyFirebaseIdToken(wrongAud)).toBeNull();
  });

  it("rejects expired tokens without fetching certs", async () => {
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "test-project-id";
    const now = Math.floor(Date.now() / 1000);

    const expired = `${toB64Url({ alg: "RS256", kid: "k1" })}.${toB64Url({
      aud: "test-project-id",
      iss: "https://securetoken.google.com/test-project-id",
      sub: "user-123",
      exp: now - 60,
      iat: now - 3600,
      auth_time: now - 3600,
    })}.sig`;
    expect(await verifyFirebaseIdToken(expired)).toBeNull();
  });

  it("returns null when NEXT_PUBLIC_FIREBASE_PROJECT_ID is unset", async () => {
    delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    expect(await verifyFirebaseIdToken("a.b.c")).toBeNull();
  });
});
