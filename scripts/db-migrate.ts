/**
 * Runner de migrations — aplica `supabase/migrations/*.sql` em ordem.
 *
 * O mesmo conjunto de migrations roda no ambiente local (este script) e no
 * Supabase hospedado (`supabase db push`). Nenhum SQL é específico de ambiente.
 *
 * Cada migration roda dentro de uma transação e é registrada em
 * `public.schema_migrations`. Uma migration que falhar reverte e interrompe —
 * o banco nunca fica em estado parcial.
 */

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Client } from 'pg';
import { loadEnv } from './lib/env';

const MIGRATIONS_DIR = path.join(process.cwd(), 'supabase', 'migrations');

async function ensureMigrationTable(client: Client): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      version text PRIMARY KEY,
      name text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

export async function runMigrations(): Promise<{ applied: string[]; skipped: string[] }> {
  const env = loadEnv();
  const client = new Client({ connectionString: env.DATABASE_URL });

  await client.connect();
  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await ensureMigrationTable(client);

    const files = (await readdir(MIGRATIONS_DIR))
      .filter((f) => f.endsWith('.sql'))
      .sort();

    if (files.length === 0) {
      throw new Error(`Nenhuma migration encontrada em ${MIGRATIONS_DIR}`);
    }

    const { rows } = await client.query<{ version: string }>('SELECT version FROM public.schema_migrations');
    const already = new Set(rows.map((r) => r.version));

    for (const file of files) {
      const version = file.replace(/\.sql$/, '');

      if (already.has(version)) {
        skipped.push(version);
        continue;
      }

      const sql = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');

      process.stdout.write(`  aplicando ${version} ... `);
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query(
          'INSERT INTO public.schema_migrations (version, name) VALUES ($1, $2)',
          [version, file],
        );
        await client.query('COMMIT');
        process.stdout.write('ok\n');
        applied.push(version);
      } catch (error) {
        await client.query('ROLLBACK');
        process.stdout.write('FALHOU\n');
        throw new Error(
          `Migration ${version} falhou e foi revertida.\n${(error as Error).message}`,
          { cause: error },
        );
      }
    }
  } finally {
    await client.end();
  }

  return { applied, skipped };
}

// Detecção de "executado como entrypoint" — precisa funcionar no Windows,
// onde `import.meta.url` usa `file:///C:/...` e `process.argv[1]` usa `C:\...`.
import { fileURLToPath } from 'node:url';

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fileURLToPath(import.meta.url) === path.resolve(entry);
  } catch {
    return false;
  }
}

if (isMainModule()) {
  loadEnv();
  console.log('Aplicando migrations...');
  runMigrations()
    .then(({ applied, skipped }) => {
      console.log(`\naplicadas: ${applied.length} | já aplicadas: ${skipped.length}`);
      if (applied.length > 0) console.log(applied.map((v) => `  + ${v}`).join('\n'));
      process.exit(0);
    })
    .catch((error) => {
      console.error(`\n${(error as Error).message}`);
      process.exit(1);
    });
}
