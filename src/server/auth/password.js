// No "server-only" import: the seed script (plain Node) reuses this file.
// It imports node:crypto, so it cannot end up in a browser bundle anyway.
import { argon2, randomBytes, timingSafeEqual } from "node:crypto";

// Argon2id with the OWASP Password Storage Cheat Sheet minimum:
// 19 MiB memory, 2 passes, 1 lane. crypto.argon2 is built into Node >= 24.7.
const PARAMS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

function derive(password, salt, params) {
  return new Promise((resolve, reject) => {
    argon2(
      "argon2id",
      { message: password, nonce: salt, ...params },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

const b64 = (buf) => buf.toString("base64").replace(/=+$/, "");

// Stored in the standard PHC string format, readable by other argon2 tools:
// $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, PARAMS);
  const { memory: m, passes: t, parallelism: p } = PARAMS;
  return `$argon2id$v=19$m=${m},t=${t},p=${p}$${b64(salt)}$${b64(key)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

export async function verifyPassword(password, stored) {
  const match = PHC.exec(stored ?? "");
  if (!match) return false;
  const [, m, t, p, salt, hash] = match;
  const expected = Buffer.from(hash, "base64");
  const key = await derive(password, Buffer.from(salt, "base64"), {
    memory: Number(m),
    passes: Number(t),
    parallelism: Number(p),
    tagLength: expected.length,
  });
  return timingSafeEqual(key, expected);
}

// Used when the email is unknown, so a failed login takes about the same time
// whether or not the account exists (no account discovery by timing).
let dummyHash;
export async function burnPasswordCheck(password) {
  dummyHash ??= await hashPassword("not-a-real-account");
  await verifyPassword(password, dummyHash);
  return false;
}
