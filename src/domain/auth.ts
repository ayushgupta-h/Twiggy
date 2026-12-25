import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

export const TOKEN_COOKIE_NAME = "twiggy_token";
export const DEFAULT_TOKEN_SCOPES = [
  "mcp:read",
  "mcp:write",
  "commerce:read",
  "commerce:write",
] as const;

export const GUEST_GROUP_SCOPES = ["group:read", "group:write"] as const;

const SCRYPT_KEY_LEN = 64;

const scryptAsync = promisify(scryptCallback) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEY_LEN).toString("hex");
  return `${salt}:${derived}`;
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, SCRYPT_KEY_LEN)).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!stored || stored.startsWith("!")) return false;
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actualBuf = scryptSync(password, salt, SCRYPT_KEY_LEN);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

export async function verifyPasswordAsync(
  password: string,
  stored: string,
): Promise<boolean> {
  if (!stored || stored.startsWith("!")) return false;
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actualBuf = await scryptAsync(password, salt, SCRYPT_KEY_LEN);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function generateBearerToken(prefix = "twg"): {
  rawToken: string;
  tokenHash: string;
} {
  const rawToken = `${prefix}_${randomBytes(32).toString("hex")}`;
  return { rawToken, tokenHash: hashToken(rawToken) };
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.get("authorization") ?? req.headers.get("Authorization");
  if (authHeader) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  const cookies = parseCookies(req.headers.get("cookie"));
  const cookieToken = cookies[TOKEN_COOKIE_NAME];
  return cookieToken ? cookieToken.trim() : null;
}
