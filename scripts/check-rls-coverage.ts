/**
 * Guard de cobertura de RLS — falha o CI se alguma tabela do schema `public`
 * não tiver Row Level Security habilitada, ou se alguma tabela sensível não
 * estiver com FORCE RLS.
 *
 * Este guard existe porque o esquecimento de um `ALTER TABLE ... ENABLE ROW
 * LEVEL SECURITY` é silencioso: a tabela fica completamente aberta para
 * qualquer usuário autenticado, e nenhum teste funcional denuncia isso
 * até alguém ler a tabela errada.
 *
 * Tabelas com exemption explícita precisam estar na lista `EXEMPT_TABLES`.
 */

import { Client } from 'pg';
import { loadEnv } from './lib/env';
import { isMainModule } from './lib/main';

/**
 * Tabelas que legitimamente não usam RLS.
 * Qualquer entrada aqui precisa de justificativa no comentário.
 */
const EXEMPT_TABLES: Record<string, string> = {
  // Tabela de controle das migrations. Só o postgres (dono) e o service_role
  // a tocam; não expõe dado de negócio. RLS aqui atrapalharia o runner.
  schema_migrations: 'Controle de migrations — sem dado de negócio.',
};

/**
 * Tabelas que devem ter FORCE RLS (o dono da tabela também obedece).
 * FORCE é o padrão em todas as tabelas de negócio; a lista abaixo é a
 * verificação de que nenhuma delas ficou sem FORCE.
 */
const REQUIRE_FORCE = true;

type Problem = { table: string; issue: string };

async function check(): Promise<Problem[]> {
  const problems: Problem[] = [];
  const client = new Client({ connectionString: loadEnv().DATABASE_URL });
  await client.connect();

  try {
    const { rows } = await client.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
      policy_count: number;
    }>(
      `SELECT c.relname,
              c.relrowsecurity,
              c.relforcerowsecurity,
              (SELECT count(*)::int
                 FROM pg_policies p
                WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policy_count
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
        ORDER BY c.relname`,
    );

    for (const table of rows) {
      if (table.relname in EXEMPT_TABLES) continue;

      if (!table.relrowsecurity) {
        problems.push({
          table: table.relname,
          issue:
            'RLS NÃO habilitado. Qualquer usuário autenticado lê e escreve esta tabela. '
            + 'Adicione `ALTER TABLE public.<tabela> ENABLE ROW LEVEL SECURITY;`.',
        });
        continue;
      }

      if (REQUIRE_FORCE && !table.relforcerowsecurity) {
        problems.push({
          table: table.relname,
          issue:
            'FORCE ROW LEVEL SECURITY ausente. O dono da tabela ignora as policies. '
            + 'Adicione `ALTER TABLE public.<tabela> FORCE ROW LEVEL SECURITY;`.',
        });
      }

      if (table.policy_count === 0) {
        problems.push({
          table: table.relname,
          issue:
            'RLS habilitado mas SEM nenhuma policy — a tabela fica inacessível '
            + '(equivalente a "ninguém lê"), o que normalmente é um erro.',
        });
      }
    }
  } finally {
    await client.end();
  }

  return problems;
}

if (isMainModule(import.meta.url)) {
  loadEnv();
  console.log('Verificando cobertura de RLS...');
  check()
    .then((problems) => {
      if (problems.length === 0) {
        console.log('✓ Todas as tabelas do schema public têm RLS completo.');
        process.exit(0);
      }
      console.error(`\n✗ ${problems.length} problema(s) de RLS:\n`);
      for (const problem of problems) {
        console.error(`  [${problem.table}] ${problem.issue}`);
      }
      process.exit(1);
    })
    .catch((error) => {
      console.error(`\nErro ao verificar RLS: ${(error as Error).message}`);
      process.exit(1);
    });
}
