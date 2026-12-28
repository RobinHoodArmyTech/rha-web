import { scrypt, randomBytes, timingSafeEqual } from "crypto";

const SALT_LENGTH = 16;
const KEY_LENGTH = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH).toString("hex");
  const hash = await new Promise<string>((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey.toString("hex"));
    });
  });
  return `${salt}:${hash}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(":");
  const hashBuffer = Buffer.from(hash, "hex");
  const derivedKey = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
  return timingSafeEqual(hashBuffer, derivedKey);
}

/**
 * Unambiguous alphabet for admin-generated passwords — omits look-alikes
 * (0/O, 1/l/I) since these are read off a screen and shared by hand.
 */
const GENERATED_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export const GENERATED_PASSWORD_LENGTH = 14;

/**
 * Cryptographically random password for admin-created users / resets.
 * Uses rejection sampling so every character is uniformly distributed.
 */
export function generatePassword(length = GENERATED_PASSWORD_LENGTH): string {
  const n = GENERATED_ALPHABET.length;
  const limit = 256 - (256 % n); // reject bytes that would bias the modulo
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte < limit) out += GENERATED_ALPHABET[byte % n];
      if (out.length === length) break;
    }
  }
  return out;
}
