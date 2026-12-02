/**
 * Cria um usuário de DESENVOLVIMENTO no ambiente local.
 *
 * O que este script cria:
 *   · `auth.users`  — identidade (equivalente ao que o GoTrue cria);
 *   · `app_users`   — perfil espelho, com o PAPEL;
 *   · `memberships` — vínculo usuário ↔ organização (interno) ou
 *                     usuário ↔ cliente (papel `client`).
 *
 * Não cria clientes, demandas nem qualquer dado de negócio. Um cliente
 * precisa existir no banco antes de uma conta de portal — e ele é criado
 * pela operação, não por este script.
 *
 * SENHA
 * Por padrão a senha é GERADA aleatoriamente e gravada em
 * `.local/dev-credentials.txt` (ignorado pelo git). Assim nenhuma senha
 * aparece em código, em comando, no histórico do shell ou em log.
 * Alternativas, em ordem de precedência:
 *   1. `--password <valor>`  — senha escolhida por quem chama;
 *   2. `NEXEL_DEV_PASSWORD`  — variável de ambiente;
 *   3. senha digitada no terminal (sem eco);
 *   4. senha gerada → `.local/dev-credentials.txt`.
 *
 * Uso:
 *   npm run dev:user -- --email voce@exemplo.com --name "Seu Nome" --role owner
 *   npm run dev:user -- --email cliente@exemplo.com --name "Cliente" \
 *                      --role client --client <uuid-do-cliente>
 */

import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { Client } from 'pg';
import { loadEnv } from './lib/env';
import { hashPassword } from './lib/passwords';
import { isMainModule } from './lib/main';
import { ROLES, type Role } from '../src/lib/permissions/catalog';

type Args = {
  email: string;
  name: string;
  role: Role;
  clientId: string | null;
  password: string | null;
};

function parseArgs(argv: string[]): Args {
  const args: Args = {
    email: '',
    name: '',
    role: 'owner',
    clientId: null,
    password: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      i += 1;
      return value ?? '';
    };

    switch (arg) {
      case '--email':
        args.email = next();
        break;
      case '--name':
        args.name = next();
        break;
      case '--role':
        args.role = next() as Role;
        break;
      case '--client':
        args.clientId = next();
        break;
      case '--password':
        args.password = next();
        break;
      default:
        break;
    }
  }

  return args;
}

/** Lê a senha do terminal sem eco. */
async function promptPassword(): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  // Oculta a digitação.
  const originalWrite = stdout.write.bind(stdout);
  stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
    const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    if (text.includes('\n') || text.includes('\r')) originalWrite('\n');
    return true;
  }) as typeof stdout.write;

  process.stdout.write('Senha: ');
  const password = await rl.question('');
  process.stdout.write('Confirmar senha: ');
  const confirm = await rl.question('');
  rl.close();
  stdout.write = originalWrite;
  process.stdout.write('\n');

  if (password !== confirm) {
    throw new Error('As senhas não coincidem.');
  }
  return password;
}

/** Gera uma senha forte e aleatória. */
function generatePassword(): string {
  return randomBytes(18).toString('base64url');
}

/** Grava a senha gerada num arquivo local ignorado pelo git. */
function saveGeneratedCredential(email: string, password: string): string {
  const dir = path.join(process.cwd(), '.local');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'dev-credentials.txt');
  appendFileSync(
    file,
    [
      '# Credenciais de desenvolvimento local — geradas por `npm run dev:user`.',
      '# Este arquivo está no .gitignore. NÃO versione.',
      `${email}\t${password}`,
      '',
    ].join('\n'),
    'utf8',
  );
  return file;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const env = loadEnv();

  if (!args.email || !args.email.includes('@')) {
    throw new Error('Informe um e-mail válido: --email voce@exemplo.com');
  }
  if (!args.name) {
    throw new Error('Informe o nome: --name "Nome Completo"');
  }
  if (!ROLES.includes(args.role)) {
    throw new Error(`Papel inválido. Use um de: ${ROLES.join(', ')}`);
  }
  if (args.role === 'client' && !args.clientId) {
    throw new Error(
      'Um usuário do tipo cliente precisa de --client <uuid do cliente>. ' +
        'O cliente precisa existir no banco — este script não cria clientes.',
    );
  }

  // Senha: explícita > ambiente > digitada > gerada.
  let password = args.password ?? env.NEXEL_DEV_PASSWORD ?? null;
  let credentialFile: string | null = null;

  if (!password) {
    password = generatePassword();
    credentialFile = saveGeneratedCredential(args.email.toLowerCase(), password);
  } else if (!args.password && !env.NEXEL_DEV_PASSWORD) {
    password = await promptPassword();
  }

  if (password.length < 8) {
    throw new Error('A senha deve ter ao menos 8 caracteres.');
  }

  const client = new Client({ connectionString: env.DATABASE_URL });
  await client.connect();

  try {
    await client.query('BEGIN');

    // ---------------------------------------------------------- organização
    const { rows: orgRows } = await client.query<{ id: string }>(
      `SELECT id FROM public.organizations WHERE slug = 'nexel' LIMIT 1`,
    );
    const organizationId = orgRows[0]?.id;
    if (!organizationId) {
      throw new Error(
        'Organização "nexel" não encontrada. Rode `npm run db:seed` antes.',
      );
    }

    // ------------------------------------------------------------ auth.users
    const { rows: existing } = await client.query<{ id: string }>(
      'SELECT id FROM auth.users WHERE email = $1',
      [args.email.toLowerCase()],
    );

    let userId = existing[0]?.id;

    if (userId) {
      await client.query(
        `UPDATE auth.users
            SET encrypted_password = $2,
                email_confirmed_at = COALESCE(email_confirmed_at, now()),
                raw_user_meta_data = $3
          WHERE id = $1`,
        [userId, hashPassword(password), JSON.stringify({ full_name: args.name })],
      );
      console.log(`↻ Auth user existente atualizado: ${args.email}`);
    } else {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO auth.users
           (aud, role, email, encrypted_password, email_confirmed_at,
            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
         VALUES ('authenticated', 'authenticated', $1, $2, now(), $3, $4, now(), now())
         RETURNING id`,
        [
          args.email.toLowerCase(),
          hashPassword(password),
          JSON.stringify({ provider: 'email', providers: ['email'] }),
          JSON.stringify({ full_name: args.name }),
        ],
      );
      userId = rows[0]!.id;
      console.log(`+ Auth user criado: ${args.email}`);
    }

    // ------------------------------------------------------------- app_users
    await client.query(
      `INSERT INTO public.app_users
         (id, organization_id, email, full_name, role, status, default_client_id)
       VALUES ($1, $2, $3, $4, $5, 'active', $6)
       ON CONFLICT (id) DO UPDATE
         SET full_name = EXCLUDED.full_name,
             role = EXCLUDED.role,
             status = 'active',
             default_client_id = EXCLUDED.default_client_id,
             deleted_at = NULL`,
      [userId, organizationId, args.email.toLowerCase(), args.name, args.role, args.clientId],
    );

    // ------------------------------------------------------------ memberships
    await client.query(
      `INSERT INTO public.memberships (user_id, organization_id, client_id, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, organization_id, client_id) DO NOTHING`,
      [userId, organizationId, args.role === 'client' ? args.clientId : null, args.role],
    );

    await client.query('COMMIT');

    console.log(`✓ Usuário de desenvolvimento pronto.`);
    console.log(`  E-mail: ${args.email}`);
    console.log(`  Papel:  ${args.role}`);
    if (args.clientId) console.log(`  Cliente: ${args.clientId}`);
    if (credentialFile) {
      console.log(`  Senha:  gravada em ${credentialFile} (ignorada pelo git)`);
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

if (isMainModule(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error('✗ Falha ao criar usuário:', error);
    process.exitCode = 1;
  });
}
