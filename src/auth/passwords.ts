import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import type { ScryptOptions } from 'node:crypto';

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
  keylen?: number;
}

interface ParsedHash {
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
}

/** OWASP-aligned defaults: N=2^15, r=8, p=1 (≈32 MiB per hash). */
export const DEFAULT_SCRYPT_PARAMS: Readonly<ScryptParams> = Object.freeze({ N: 32768, r: 8, p: 1, keylen: 32 });

const SALT_BYTES = 16;
const MAXMEM = 256 * 1024 * 1024;

// Bounds keep a tampered DB row from turning login into a CPU/memory bomb.
const LIMITS = { N: 2 ** 20, r: 16, p: 4, keylen: 64 };

function scryptAsync(password: string, salt: Buffer, keylen: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, options, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

function parseStoredHash(stored: unknown): ParsedHash | null {
  if (typeof stored !== 'string') return null;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!withLimits({ N, r, p })) return null;

  const salt = Buffer.from(parts[4], 'base64');
  const hash = Buffer.from(parts[5], 'base64');
  if (salt.length < SALT_BYTES || hash.length < 16) return null;

  return { N, r, p, salt, hash };
}

function withLimits({ N, r, p }: { N: number; r: number; p: number }): boolean {
  return (
    Number.isInteger(N) &&
    Number.isInteger(r) &&
    Number.isInteger(p) &&
    N >= 1024 &&
    N <= LIMITS.N &&
    (N & (N - 1)) === 0 &&
    r >= 1 &&
    r <= LIMITS.r &&
    p >= 1 &&
    p <= LIMITS.p
  );
}

/** Returns `scrypt$N$r$p$salt$hash` — parameters travel with the value. */
export async function hashPassword(password: unknown, params: ScryptParams = DEFAULT_SCRYPT_PARAMS): Promise<string> {
  const { N, r, p, keylen = 32 } = params;
  if (!withLimits({ N, r, p }) || keylen < 16 || keylen > LIMITS.keylen) {
    throw new Error('Unsupported scrypt parameters');
  }

  const salt = randomBytes(SALT_BYTES);
  const derived = await scryptAsync(String(password), salt, keylen, { N, r, p, maxmem: MAXMEM });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

/** Never throws on malformed input — a broken hash is simply "no match". */
export async function verifyPassword(password: unknown, stored: unknown): Promise<boolean> {
  const parsed = parseStoredHash(stored);
  if (!parsed) return false;

  try {
    const derived = await scryptAsync(String(password), parsed.salt, parsed.hash.length, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: MAXMEM,
    });
    if (derived.length !== parsed.hash.length) return false;
    return timingSafeEqual(derived, parsed.hash);
  } catch {
    return false;
  }
}
