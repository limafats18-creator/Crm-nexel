/**
 * Verificação de paridade entre o catálogo TypeScript e o banco.
 *
 * Falha o CI se houver divergência:
 *   · permissão no TS que não existe no banco;
 *   · permissão no banco que não existe no TS;
 *   · concessão por papel diferente entre TS e banco;
 *   · papel no TS que não existe no enum `app_role` do banco;
 *   · concessão de ação `financial` ao papel `admin` (viola ADR-005).
 *
 * Modo `--static`: verifica apenas o catálogo TypeScript, sem tocar no
 * banco. Usado no job de CI que roda antes do Postgres estar disponível.
 */

import { Client } from 'pg';
import { loadEnv } from './lib/env';
import { isMainModule } from './lib/main';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  ROLES,
  type Role,
} from '../src/lib/permissions/catalog';

type Problem = { kind: string; detail: string };

/**
 * Verificações que não dependem do banco.
 *
 * O catálogo já se autovalida na carga (ver `assertGrantsAreValid`), mas
 * aqui falhamos com uma mensagem legível em vez de um stack trace.
 */
function checkStatic(): Problem[] {
  const problems: Problem[] = [];
  const known = new Set(PERMISSIONS.map((p) => p.key));

  for (const role of ROLES) {
    for (const key of ROLE_PERMISSIONS[role]) {
      if (!known.has(key)) {
        problems.push({
          kind: 'concessão para permissão inexistente',
          detail: `Papel "${role}" concede "${key}", que não existe no catálogo.`,
        });
      }
    }
  }

  // ADR-005: o administrador técnico nunca recebe ação financeira pelo papel.
  for (const key of ROLE_PERMISSIONS.admin) {
    if (key.endsWith('.financial')) {
      problems.push({
        kind: 'violação do ADR-005',
        detail:
          `Papel "admin" concede "${key}" no catálogo. ` +
          'A permissão financeira do administrador técnico só pode existir como ' +
          'override individual concedido por sócio.',
      });
    }
  }

  return problems;
}

async function check(): Promise<Problem[]> {
  const problems: Problem[] = [];
  const client = new Client({ connectionString: loadEnv().DATABASE_URL });
  await client.connect();

  try {
    // --- 1. Papéis: TS vs enum do banco -------------------------------------
    const { rows: roleRows } = await client.query<{ rolname: string }>(
      `SELECT e.enumlabel AS rolname
       FROM pg_type t
       JOIN pg_enum e ON e.enumtypid = t.oid
       WHERE t.typname = 'app_role'
       ORDER BY e.enumsortorder`,
    );
    const dbRoles = new Set(roleRows.map((r) => r.rolname));
    for (const role of ROLES) {
      if (!dbRoles.has(role)) {
        problems.push({
          kind: 'papel ausente no enum app_role',
          detail: `TS define "${role}", mas o enum do banco não tem.`,
        });
      }
    }
    for (const dbRole of dbRoles) {
      if (!ROLES.includes(dbRole as Role)) {
        problems.push({
          kind: 'papel no enum sem correspondente no TS',
          detail: `Banco tem "${dbRole}", que não está em ROLES.`,
        });
      }
    }

    // --- 2. Permissões: TS vs banco ------------------------------------------
    const { rows: permRows } = await client.query<{ key: string }>(
      'SELECT key FROM public.permissions',
    );
    const dbPermissions = new Set(permRows.map((r) => r.key));
    const tsPermissions = new Set(PERMISSIONS.map((p) => p.key));

    for (const key of tsPermissions) {
      if (!dbPermissions.has(key)) {
        problems.push({
          kind: 'permissão ausente no banco',
          detail: `TS define "${key}" (falta rodar o seed).`,
        });
      }
    }
    for (const key of dbPermissions) {
      if (!tsPermissions.has(key)) {
        problems.push({
          kind: 'permissão no banco sem correspondente no TS',
          detail: `"${key}" existe no banco e não no catálogo.`,
        });
      }
    }

    // --- 3. Concessões por papel ---------------------------------------------
    const { rows: grantRows } = await client.query<{ role: string; permission_key: string }>(
      'SELECT role::text AS role, permission_key FROM public.role_permissions WHERE allowed',
    );
    const dbGrants = new Map<string, Set<string>>();
    for (const row of grantRows) {
      if (!dbGrants.has(row.role)) dbGrants.set(row.role, new Set());
      dbGrants.get(row.role)!.add(row.permission_key);
    }

    for (const role of ROLES) {
      const tsGrants = new Set(ROLE_PERMISSIONS[role]);
      const dbRoleGrants = dbGrants.get(role) ?? new Set<string>();

      for (const key of tsGrants) {
        if (!dbRoleGrants.has(key)) {
          problems.push({
            kind: 'concessão ausente no banco',
            detail: `Papel "${role}" deveria ter "${key}" (falta rodar o seed).`,
          });
        }
      }
      for (const key of dbRoleGrants) {
        if (!tsGrants.has(key)) {
          problems.push({
            kind: 'concessão no banco sem correspondente no TS',
            detail: `Papel "${role}" tem "${key}" no banco, mas não no catálogo.`,
          });
        }
      }
    }

    // --- 4. ADR-005: admin jamais recebe 'financial' pelo papel ---------------
    for (const key of dbGrants.get('admin') ?? []) {
      if (key.endsWith('.financial')) {
        problems.push({
          kind: 'violação do ADR-005',
          detail: `Papel "admin" tem a permissão financeira "${key}" no seed. `
            + 'A permissão financeira do administrador técnico só pode existir como '
            + 'override individual concedido por sócio.',
        });
      }
    }

    // --- 5. Toda concessão do banco deve referenciar uma permissão válida -----
    for (const key of dbGrants.get('owner') ?? []) {
      if (!dbPermissions.has(key)) {
        problems.push({
          kind: 'concessão órfã',
          detail: `"${key}" é concedida a "owner" mas não existe em public.permissions.`,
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
  const staticOnly = process.argv.includes('--static');

  if (staticOnly) {
    const problems = checkStatic();
    if (problems.length === 0) {
      console.log('✓ Catálogo TypeScript válido (verificação estática).');
      process.exit(0);
    }
    console.error(`\n✗ ${problems.length} problema(s) no catálogo:\n`);
    for (const problem of problems) {
      console.error(`  [${problem.kind}] ${problem.detail}`);
    }
    process.exit(1);
  }

  console.log('Verificando paridade do catálogo de permissões...');
  check()
    .then((problems) => {
      if (problems.length === 0) {
        console.log('✓ Paridade confirmada: TypeScript e banco estão alinhados.');
        process.exit(0);
      }
      console.error(`\n✗ ${problems.length} divergência(s) encontrada(s):\n`);
      for (const problem of problems) {
        console.error(`  [${problem.kind}] ${problem.detail}`);
      }
      console.error('\nRode `npm run db:seed` para sincronizar.');
      process.exit(1);
    })
    .catch((error) => {
      console.error(`\nErro ao verificar paridade: ${(error as Error).message}`);
      process.exit(1);
    });
}
