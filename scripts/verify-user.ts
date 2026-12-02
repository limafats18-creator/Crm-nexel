/**
 * Verifica o acesso efetivo de uma conta no ambiente local.
 *
 * Responde, sem revelar nenhum segredo:
 *   · a conta existe e está habilitada?
 *   · o login funciona (a senha bate)?
 *   · qual o papel efetivo?
 *   · quantas permissões a conta possui?
 *   · a conta tem acesso financeiro?
 *
 * Uso:
 *   npm run dev:check -- --email lima.fats18@gmail.com
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { loadEnv } from './lib/env';
import { isMainModule } from './lib/main';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from '../src/lib/permissions/catalog';

const FINANCIAL_PERMISSIONS = [
  'client.record.financial',
  'contract.record.financial',
  'invoice.record.financial',
  'expense.record.financial',
  'kpi.financial.read',
];

function parseEmail(): string | null {
  const index = process.argv.indexOf('--email');
  if (index === -1) return null;
  return (process.argv[index + 1] ?? '').toLowerCase().trim() || null;
}

/** Lê a senha do arquivo local de credenciais — nunca a imprime. */
function readStoredPassword(email: string): string | null {
  const file = path.join(process.cwd(), '.local', 'dev-credentials.txt');
  try {
    const content = readFileSync(file, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const [storedEmail, password] = line.split('\t');
      if (storedEmail?.trim().toLowerCase() === email && password) {
        return password.trim();
      }
    }
  } catch {
    // Arquivo ausente: sem senha local para conferir.
  }
  return null;
}

async function main(): Promise<void> {
  const email = parseEmail();
  if (!email) {
    throw new Error('Informe o e-mail: npm run dev:check -- --email voce@exemplo.com');
  }

  const env = loadEnv();
  const client = new Client({ connectionString: env.DATABASE_URL });
  await client.connect();

  try {
    // ------------------------------------------------------------- identidade
    const { rows: authRows } = await client.query<{
      id: string;
      encrypted_password: string | null;
      email_confirmed_at: string | null;
    }>(
      `SELECT id, encrypted_password, email_confirmed_at
         FROM auth.users
        WHERE email = $1`,
      [email],
    );
    const auth = authRows[0];

    if (!auth) {
      console.log(`✗ Não existe usuário de autenticação para ${email}.`);
      process.exitCode = 1;
      return;
    }

    const { rows: profileRows } = await client.query<{
      role: Role;
      status: string;
      full_name: string | null;
    }>(
      `SELECT role, status, full_name
         FROM public.app_users
        WHERE id = $1 AND deleted_at IS NULL`,
      [auth.id],
    );
    const profile = profileRows[0];

    if (!profile) {
      console.log(`✗ A conta existe em auth.users, mas não há perfil em app_users.`);
      console.log('  Ela não consegue entrar no sistema — o perfil é o que dá o papel.');
      process.exitCode = 1;
      return;
    }

    // ------------------------------------------------------ permissões reais
    const { rows: grants } = await client.query<{ permission_key: string }>(
      `SELECT rp.permission_key
         FROM public.role_permissions rp
        WHERE rp.role = $1 AND rp.allowed`,
      [profile.role],
    );

    const { rows: overrides } = await client.query<{
      permission_key: string;
      allowed: boolean;
    }>(
      `SELECT permission_key, allowed
         FROM public.user_permission_overrides
        WHERE user_id = $1
          AND (expires_at IS NULL OR expires_at > now())`,
      [auth.id],
    );

    const effective = new Set(grants.map((g) => g.permission_key));
    for (const override of overrides) {
      if (override.allowed) effective.add(override.permission_key);
      else effective.delete(override.permission_key);
    }

    const financial = FINANCIAL_PERMISSIONS.filter((key) => effective.has(key));

    // ------------------------------------------------------------- relatório
    console.log(`\nConta: ${email}`);
    console.log(`  Nome:        ${profile.full_name ?? '—'}`);
    console.log(`  Papel:       ${ROLE_LABELS[profile.role]} (${profile.role})`);
    console.log(`  Status:      ${profile.status}`);
    console.log(`  Confirmado:  ${auth.email_confirmed_at ? 'sim' : 'NÃO'}`);
    console.log(`  Permissões: ${effective.size}`);

    const individual = overrides.filter((o) => o.allowed).map((o) => o.permission_key);
    if (individual.length > 0) {
      console.log(`  Concessões individuais: ${individual.join(', ')}`);
    }

    if (financial.length > 0) {
      console.log(`  Financeiro:  SIM (${financial.join(', ')})`);
    } else {
      console.log('  Financeiro:  NÃO');
      console.log(
        '    O papel "admin" não recebe ação `financial` (ADR-005). ' +
          'Um sócio pode conceder individualmente.',
      );
    }

    console.log(`\n  ${ROLE_DESCRIPTIONS[profile.role]}`);

    // -------------------------------------------------------------- login
    const stored = readStoredPassword(email);
    if (!stored) {
      console.log(
        '\n  Senha local: não disponível em .local/dev-credentials.txt.\n' +
          '  Use o link mágico pela tela de login (a caixa de saída local fica\n' +
          '  em http://127.0.0.1:9999/dev/outbox).',
      );
      return;
    }

    const baseUrl = env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:9999';
    const response = await fetch(`${baseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: 'local-anon-key' },
      body: JSON.stringify({ email, password: stored }),
    });

    console.log(
      response.ok
        ? '  Login:      ✓ funciona (senha conferida no gateway local)'
        : '  Login:      ✗ falhou — a senha do arquivo local não confere',
    );
    console.log('');
  } finally {
    await client.end();
  }
}

if (isMainModule(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error('✗ Erro:', error);
    process.exitCode = 1;
  });
}
