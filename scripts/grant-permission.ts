/**
 * Concessão individual de permissão — o mecanismo da ADR-005.
 *
 * A permissão financeira do administrador técnico NÃO vem pelo papel: ela
 * existe apenas como concessão individual, registrada em
 * `public.user_permission_overrides`. É esta a separação que a D-P4
 * definiu: o papel `admin` gerencia a operação; o dinheiro exige uma
 * decisão consciente de um sócio, com rastro em auditoria.
 *
 * A concessão é idempotente e auditada:
 *   · `granted_by` — quem concedeu (precisa ter o papel `owner`);
 *   · `reason` — por que foi concedida;
 *   · `expires_at` — opcional; sem data, a concessão é permanente.
 *
 * Uso:
 *   npm run dev:grant -- --email alvo@exemplo.com \
 *     --by concedente@exemplo.com \
 *     --permissions invoice.record.financial,expense.record.financial \
 *     --reason "Acesso financeiro para operação própria"
 *
 *   npm run dev:grant -- --email alvo@exemplo.com --by concedente@exemplo.com \
 *     --all-financial --reason "..."
 */

import { Client } from 'pg';
import { loadEnv } from './lib/env';
import { isMainModule } from './lib/main';
import {
  FINANCIAL_PERMISSION_KEYS,
  PERMISSION_SET,
  type PermissionKey,
} from '../src/lib/permissions/catalog';

export type GrantRequest = {
  /** E-mail de quem recebe a concessão. */
  targetEmail: string;
  /** E-mail de quem concede — precisa ter o papel `owner`. */
  grantedByEmail: string;
  /** Chaves de permissão a conceder. Opcional quando `allFinancial` é usado. */
  permissions?: string[];
  /** Concede todas as permissões de ação `financial`. */
  allFinancial?: boolean;
  /** Justificativa — obrigatória. */
  reason: string;
  /** Expiração opcional (ISO). Sem data, a concessão é permanente. */
  expiresAt?: string | null;
};

export type GrantResult = {
  granted: string[];
  granter: { id: string; email: string };
  target: { id: string; email: string; role: string };
};

/**
 * Executa a concessão.
 *
 * Regras verificadas aqui, antes de qualquer escrita:
 *   1. o concedente existe e tem o papel `owner`;
 *   2. o alvo existe;
 *   3. as permissões existem no catálogo canônico;
 *   4. a justificativa é obrigatória;
 *   5. não se concede a si mesmo (o `owner` já tem tudo).
 */
export async function grantPermissions(
  request: GrantRequest,
  client: Client,
): Promise<GrantResult> {
  const targetEmail = request.targetEmail.toLowerCase().trim();
  const grantedByEmail = request.grantedByEmail.toLowerCase().trim();

  if (!request.reason || request.reason.trim() === '') {
    throw new Error(
      'Informe --reason. Toda concessão individual precisa de justificativa registrada.',
    );
  }

  const permissions: PermissionKey[] = request.allFinancial
    ? [...FINANCIAL_PERMISSION_KEYS]
    : (request.permissions ?? []);

  if (permissions.length === 0) {
    throw new Error(
      'Informe --permissions <chaves> ou --all-financial. ' +
        'Sem o catálogo, ver src/lib/permissions/catalog.ts.',
    );
  }

  const invalid = permissions.filter((key) => !PERMISSION_SET.has(key));
  if (invalid.length > 0) {
    throw new Error(
      `Permissões inexistentes no catálogo: ${invalid.join(', ')}. ` +
        'Consulte src/lib/permissions/catalog.ts.',
    );
  }

  // O concedente precisa existir e ser sócia — a D-P4 é explícita:
  // "essa permissão poderá ser concedida exclusivamente por um dos sócios".
  const { rows: granterRows } = await client.query<{ id: string; role: string; email: string }>(
    `SELECT id, role, email FROM public.app_users
      WHERE email = $1 AND deleted_at IS NULL`,
    [grantedByEmail],
  );
  const granter = granterRows[0];

  if (!granter) {
    throw new Error(
      `O concedente "${grantedByEmail}" não existe em app_users. ` +
        'A concessão precisa vir de um sócio identificado.',
    );
  }
  if (granter.role !== 'owner') {
    throw new Error(
      `O concedente "${grantedByEmail}" tem o papel "${granter.role}". ` +
        'Somente um sócio (owner) pode conceder permissão financeira.',
    );
  }

  const { rows: targetRows } = await client.query<{ id: string; role: string; email: string }>(
    `SELECT id, role, email FROM public.app_users
      WHERE email = $1 AND deleted_at IS NULL`,
    [targetEmail],
  );
  const target = targetRows[0];

  if (!target) {
    throw new Error(`O alvo "${targetEmail}" não existe em app_users.`);
  }
  if (target.id === granter.id) {
    throw new Error(
      'Conceder a si mesmo é redundante: o papel "owner" já tem todas as permissões.',
    );
  }

  await client.query('BEGIN');

  try {
    for (const key of permissions) {
      await client.query(
        `INSERT INTO public.user_permission_overrides
           (user_id, permission_key, allowed, granted_by, granted_at, expires_at, reason)
         VALUES ($1, $2, true, $3, now(), $4, $5)
         ON CONFLICT (user_id, permission_key) DO UPDATE
           SET allowed = true,
               granted_by = EXCLUDED.granted_by,
               granted_at = now(),
               expires_at = EXCLUDED.expires_at,
               reason = EXCLUDED.reason`,
        [target.id, key, granter.id, request.expiresAt ?? null, request.reason],
      );
    }

    // Trilha de auditoria: quem concedeu, a quem, o quê e por quê.
    await client.query(
      `INSERT INTO public.audit_log
         (organization_id, actor_user_id, action, entity_type, entity_id, after_state)
       VALUES ((SELECT organization_id FROM public.app_users WHERE id = $1),
               $1, 'permission.granted', 'app_user', $2, $3::jsonb)`,
      [
        granter.id,
        target.id,
        JSON.stringify({
          permissions,
          expires_at: request.expiresAt ?? null,
          reason: request.reason,
        }),
      ],
    );

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }

  return {
    granted: permissions,
    granter: { id: granter.id, email: granter.email },
    target: { id: target.id, email: target.email, role: target.role },
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv: string[]): GrantRequest {
  const request: GrantRequest = {
    targetEmail: '',
    grantedByEmail: '',
    permissions: [],
    allFinancial: false,
    reason: '',
    expiresAt: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const next = () => {
      const value = argv[i + 1] ?? '';
      i += 1;
      return value;
    };

    switch (argv[i]) {
      case '--email':
        request.targetEmail = next();
        break;
      case '--by':
        request.grantedByEmail = next();
        break;
      case '--permissions':
        request.permissions = next()
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);
        break;
      case '--all-financial':
        request.allFinancial = true;
        break;
      case '--reason':
        request.reason = next();
        break;
      case '--expires':
        request.expiresAt = next();
        break;
      default:
        break;
    }
  }

  return request;
}

async function main(): Promise<void> {
  const request = parseArgs(process.argv.slice(2));

  if (!request.targetEmail) throw new Error('Informe --email <alvo>.');
  if (!request.grantedByEmail) throw new Error('Informe --by <quem concede>.');

  const client = new Client({ connectionString: loadEnv().DATABASE_URL });
  await client.connect();

  try {
    const result = await grantPermissions(request, client);

    console.log(`✓ ${result.granted.length} permissão(ões) concedida(s) a ${result.target.email}.`);
    console.log(`  Papel do alvo: ${result.target.role}`);
    console.log(`  Concedido por: ${result.granter.email} (owner)`);
    console.log(`  Justificativa: ${request.reason}`);
    if (request.expiresAt) console.log(`  Expira em: ${request.expiresAt}`);
    for (const key of result.granted) console.log(`  + ${key}`);
  } finally {
    await client.end();
  }
}

if (isMainModule(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error('✗ Falha na concessão:', error);
    process.exitCode = 1;
  });
}
