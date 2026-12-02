/**
 * Setup global dos testes.
 *
 * Carrega .env.local / .env e, na ausência de DATABASE_URL explícito, usa o
 * Postgres local portátil (mesmo default de scripts/lib/env.ts) — assim os
 * testes de isolamento rodam sem configuração extra no ambiente de
 * desenvolvimento.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

function loadDotEnv(): void {
  const cwd = process.cwd();
  for (const name of ['.env.local', '.env']) {
    const file = path.join(cwd, name);
    if (!existsSync(file)) continue;
    const content = readFileSync(file, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = value;
    }
  }
}

loadDotEnv();

/** URL do Postgres para os testes. Cai no stack local se nada for definido. */
export const TEST_DATABASE_URL =
  process.env.DATABASE_URL?.trim() !== '' && process.env.DATABASE_URL
    ? process.env.DATABASE_URL
    : `postgresql://${process.env.LOCAL_PG_USER ?? 'postgres'}:` +
      `${process.env.LOCAL_PG_PASSWORD ?? 'nexel_local_dev'}@127.0.0.1:` +
      `${process.env.LOCAL_PG_PORT ?? '5433'}/${process.env.LOCAL_PG_DB ?? 'nexel'}`;

process.env.DATABASE_URL = TEST_DATABASE_URL;

export const HAS_DATABASE = TEST_DATABASE_URL.trim() !== '';
