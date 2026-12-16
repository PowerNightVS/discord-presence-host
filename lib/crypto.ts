import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const VERSION = "v1";
const HKDF_SALT = "discord-presence-host";
const HKDF_INFO = "dph:token:aes-256-gcm:v1";

function deriveKey(secret: string | undefined = process.env.TOKEN_ENC_KEY): Buffer {
  if (!secret || secret.length < 16) {
    throw new Error("TOKEN_ENC_KEY is missing or shorter than 16 characters");
  }
  return Buffer.from(hkdfSync("sha256", Buffer.from(secret, "utf8"), HKDF_SALT, HKDF_INFO, 32));
}

/** Returns "v1.<iv>.<tag>.<ciphertext>" (base64url). */
export function encryptToken(plain: string, secret?: string): string {
  const key = deriveKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptToken(blob: string, secret?: string): string {
  const [v, iv, tag, ct] = blob.split(".");
  if (v !== VERSION || !iv || !tag || !ct) throw new Error("Unrecognised token ciphertext format");
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

/** The only form a token may ever take in a log line. */
export function maskToken(token: string): string {
  return `${token.slice(0, 8)}…`;
}
