import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

function key(secret: string): Buffer {
  return scryptSync(secret, "fred-connection-v1", 32);
}

export function seal(value: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function open(value: string, secret: string): string {
  const raw = Buffer.from(value, "base64");
  if (raw.length < 29) throw new Error("Conexão inválida.");
  const decipher = createDecipheriv("aes-256-gcm", key(secret), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}
