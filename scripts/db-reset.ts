/**
 * Reset completo do banco local de desenvolvimento.
 *
 * Cria o banco do zero: bootstrap + migrations + seed. Usado no CI e
 * quando uma migration precisa ser re-validada do zero.
 *
 * NUNCA rode contra um banco com dados reais.
 */

import { Client } from 'pg';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv } from './lib/env';

const exec = promisify(execFile);

const MIGRATIONS_DIR = path.join(process.cwd(), 'supabase', 'migrations');
const BOOTSTRAP_FILE = path.join(process.cwd(), 'supabase', 'local', 'bootstrap.sql');

/** Extrai host/porta/usuário do DATABASE_URL sem expor a senha. */
function parseConnectionString(connectionString: string) {
  const url = new URL(connectionString);
  return {
    host: url.hostname,
    port: url.port || '5432',
    user: url.username,
    password: url.password,
    database: url.pathname.replace(/^\//, ''),
  };
}

async function reset(): Promise<void> {
  const connectionString = loadEnv().DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL não configurada.');

  const conn = parseConnectionString(connectionString);
  const adminUrl = `postgresql://${conn.user}:${conn.password}@${conn.host}:${conn.port}/postgres`;

  // 1. Derruba e recria o banco de aplicação.
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [conn.database],
    );
    await admin.query(`DROP DATABASE IF EXISTS "${conn.database}"`);
    await admin.query(`CREATE DATABASE "${conn.database}"`);
    console.log(`  = banco "${conn.database}" recriado`);
  } finally {
    await admin.end();
  }

  // 2. Bootstrap (roles, schema auth/storage, extensões).
  const bootstrapSql = await readFile(BOOTSTRAP_FILE, 'utf8');
  const app = new Client({ connectionString });
  await app.connect();
  try {
    await app.query(bootstrapSql);
    console.log('  = bootstrap aplicado');
  } finally {
    await app.end();
  }

  // 3. Tabela de controle das migrations (criada antes da 1ª migration,
  //    porque cada migration registra a própria aplicação nela).
  const tracker = new Client({ connectionString });
  await tracker.connect();
  try {
    await tracker.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        version text PRIMARY KEY,
        name text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `);
  } finally {
    await tracker.end();
  }

  // 4. Migrations em ordem de nome.
  const files = (await readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    const client = new Client({ connectionString });
    await client.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        'INSERT INTO public.schema_migrations (version, name) VALUES ($1, $2)',
        [file.replace(/\.sql$/, ''), file],
      );
      await client.query('COMMIT');
      console.log(`  + ${file}`);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw new Error(`Migration ${file} falhou:\n${(error as Error).message}`, { cause: error });
    } finally {
      await client.end();
    }
  }

  console.log('\nReset concluído. Rode `npm run db:seed` para popular o catálogo.');
}

reset()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(`\n${(error as Error).message}`);
    process.exit(1);
  });
