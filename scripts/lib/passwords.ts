/**
 * Hash de senha para o ambiente LOCAL.
 *
 * `scrypt` da biblioteca padrão do Node — sem dependência externa.
 *
 * ATENÇÃO: este formato é EXCLUSIVO do ambiente de desenvolvimento local.
 * O GoTrue (Supabase) usa bcrypt e é quem gerencia `auth.users` em
 * produção. Este módulo existe apenas para o gateway local e para o
 * script que cria usuários de desenvolvimento.
 */

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT_N = 16384;
const SCRYPT_r = 8;
const SCRYPT_p = 1;
const SCRYPT_KEYLEN = 64;

function b64url(input: Buffer): string {
  return input
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function b64urlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded + '='.repeat((4 - (padded.length % 4)) % 4), 'base64');
}

/** Gera hash no formato `scrypt$N$r$p$salt$hash`. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_r,
    p: SCRYPT_p,
  });
  return ['scrypt', SCRYPT_N, SCRYPT_r, SCRYPT_p, b64url(salt), b64url(derived)].join('$');
}

/** Confere a senha contra o hash, em tempo constante. */
export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const [, nRaw, rRaw, pRaw, saltRaw, hashRaw] = parts;
  if (!nRaw || !rRaw || !pRaw || !saltRaw || !hashRaw) return false;

  const salt = b64urlDecode(saltRaw);
  const expected = b64urlDecode(hashRaw);

  let derived: Buffer;
  try {
    derived = scryptSync(password, salt, expected.length, {
      N: Number(nRaw),
      r: Number(rRaw),
      p: Number(pRaw),
    });
  } catch {
    return false;
  }
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}
