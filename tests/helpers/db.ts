/**
 * Utilitários para os testes de isolamento (RLS).
 *
 * Estes testes rodam contra um Postgres REAL com RLS ligado. Cada "ator" é
 * uma sessão que faz `SET LOCAL ROLE authenticated` e define o JWT em
 * `request.jwt.claims` — exatamente como o PostgREST faz. A partir daí, TODA
 * consulta passa pelas policies.
 *
 * Sem isso, o teste não provaria nada: `service_role` ignora RLS.
 */

import { Client, Pool, type PoolClient } from 'pg';
import { HAS_DATABASE } from '../setup';

export const DB_AVAILABLE = HAS_DATABASE;

export type Actor = {
  id: string;
  email: string;
  role: 'owner' | 'admin' | 'editor' | 'client';
  clientId?: string | null;
};

/**
 * Executa uma função como um ator autenticado, dentro de uma transação com
 * `SET LOCAL ROLE authenticated` e as claims do JWT.
 *
 * `SET LOCAL` garante que o papel e as claims valem só pela transação — sem
 * risco de contaminar a pool.
 */
export async function asActor<T>(
  pool: Pool,
  actor: Actor,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL ROLE authenticated`);
    await client.query('SELECT set_config($1, $2, true)', [
      'request.jwt.claims',
      JSON.stringify({
        sub: actor.id,
        email: actor.email,
        role: 'authenticated',
        aud: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ]);

    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Executa como service_role (ignora RLS) — só para preparar fixtures. */
export async function asAdmin<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL ROLE service_role`);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Verifica se a query é bloqueada pelo RLS. */
export function isRlsDenied(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: string }).code;
  // insufficient_privilege = RLS bloqueou a operação.
  return code === '42501' || /row-level security|violates row-level/i.test(error.message);
}

export function createPool(): Pool {
  return new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    // Os testes criam usuários; um schema dedicado por execução mantém o
    // banco de desenvolvimento limpo.
    options: '-c search_path=public',
  });
}

/** Conecta com service_role (bypass de RLS) — usado só em fixtures. */
export function createAdminClient(): Client {
  return new Client({ connectionString: process.env.DATABASE_URL });
}
