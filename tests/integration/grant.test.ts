/**
 * Teste do mecanismo de concessão individual de permissão (ADR-005).
 *
 * A D-P4 diz: o administrador técnico não tem acesso financeiro; esse
 * acesso só existe por concessão explícita de um sócio. Este teste prova
 * que o mecanismo se comporta como projetado:
 *
 *   1. um não-sócio NÃO consegue conceder;
 *   2. um sócio concede, e a permissão passa a valer de fato;
 *   3. a concessão fica registrada em `audit_log`;
 *   4. a semântica de precedência (override > papel) vale;
 *   5. a revogação volta o usuário ao estado do papel.
 *
 * As contas são fixtures de teste, criadas e removidas aqui.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { HAS_DATABASE, TEST_DATABASE_URL } from '../setup';
import { grantPermissions } from '../../scripts/grant-permission';
import {
  FINANCIAL_PERMISSION_KEYS,
  PERMISSION_SET,
} from '../../src/lib/permissions/catalog';

const OWNER_EMAIL = 'grant.teste.owner@nexel.local';
const ADMIN_EMAIL = 'grant.teste.admin@nexel.local';
const EDITOR_EMAIL = 'grant.teste.editor@nexel.local';

let admin: Client;
const createdEmails: string[] = [];

async function createUser(email: string, fullName: string, role: string): Promise<string> {
  // `app_users.id` referencia `auth.users.id` — o espelho precisa existir.
  // Idempotente: uma execução anterior interrompida não pode quebrar esta.
  const { rows: authRows } = await admin.query<{ id: string }>(
    `INSERT INTO auth.users
       (aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
     VALUES ('authenticated', 'authenticated', $1, NULL, now(), $2, $3, now(), now())
     ON CONFLICT (email) DO UPDATE
       SET raw_user_meta_data = EXCLUDED.raw_user_meta_data
     RETURNING id`,
    [
      email,
      JSON.stringify({ provider: 'email', providers: ['email'] }),
      JSON.stringify({ full_name: fullName }),
    ],
  );
  const userId = authRows[0]!.id;
  createdEmails.push(email);

  const { rows } = await admin.query<{ id: string }>(
    `INSERT INTO public.app_users
       (id, organization_id, email, full_name, role, status)
     VALUES ($1, (SELECT id FROM public.organizations WHERE slug = 'nexel' LIMIT 1),
             $2, $3, $4, 'active')
     ON CONFLICT (id) DO UPDATE
       SET role = EXCLUDED.role, status = 'active', deleted_at = NULL
     RETURNING id`,
    [userId, email, fullName, role],
  );
  return rows[0]!.id;
}

/** Permissões efetivas do usuário, resolvendo override sobre papel. */
async function effectivePermissions(userId: string): Promise<Set<string>> {
  const { rows: profileRows } = await admin.query<{ role: string }>(
    'SELECT role FROM public.app_users WHERE id = $1',
    [userId],
  );
  const role = profileRows[0]!.role;

  const { rows: grants } = await admin.query<{ permission_key: string }>(
    'SELECT permission_key FROM public.role_permissions WHERE role = $1 AND allowed',
    [role],
  );
  const effective = new Set(grants.map((g) => g.permission_key));

  const { rows: overrides } = await admin.query<{
    permission_key: string;
    allowed: boolean;
  }>(
    `SELECT permission_key, allowed
       FROM public.user_permission_overrides
      WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > now())`,
    [userId],
  );

  for (const override of overrides) {
    if (override.allowed) effective.add(override.permission_key);
    else effective.delete(override.permission_key);
  }

  return effective;
}

describe.skipIf(!HAS_DATABASE)('Concessão individual de permissão (ADR-005)', () => {
  let ownerId: string;
  let adminId: string;
  let editorId: string;

  beforeAll(async () => {
    admin = new Client({ connectionString: TEST_DATABASE_URL });
    await admin.connect();

    ownerId = await createUser(OWNER_EMAIL, 'Sócio Teste', 'owner');
    adminId = await createUser(ADMIN_EMAIL, 'Admin Teste', 'admin');
    editorId = await createUser(EDITOR_EMAIL, 'Editor Teste', 'editor');
  }, 30_000);

  afterAll(async () => {
    if (!admin) return;
    // As concessões saem primeiro: `granted_by` referencia `app_users`
    // com ON DELETE RESTRICT.
    await admin.query(
      `DELETE FROM public.user_permission_overrides
        WHERE user_id IN (SELECT id FROM public.app_users WHERE email = ANY($1))
           OR granted_by IN (SELECT id FROM public.app_users WHERE email = ANY($1))`,
      [createdEmails],
    );
    for (const email of createdEmails) {
      await admin.query('DELETE FROM public.app_users WHERE email = $1', [email]);
      await admin.query('DELETE FROM auth.users WHERE email = $1', [email]);
    }
    await admin.end();
  }, 30_000);

  it('o administrador técnico NÃO tem acesso financeiro pelo papel', async () => {
    const permissions = await effectivePermissions(adminId);

    for (const key of FINANCIAL_PERMISSION_KEYS) {
      expect(permissions.has(key)).toBe(false);
    }
  });

  it('um não-sócio não consegue conceder permissão', async () => {
    await expect(
      grantPermissions(
        {
          targetEmail: ADMIN_EMAIL,
          grantedByEmail: EDITOR_EMAIL,
          allFinancial: true,
          reason: 'deveria falhar',
        },
        admin,
      ),
    ).rejects.toThrow(/Somente um sócio/);
  });

  it('um não-sócio não consegue conceder nem permissão não financeira', async () => {
    await expect(
      grantPermissions(
        {
          targetEmail: ADMIN_EMAIL,
          grantedByEmail: EDITOR_EMAIL,
          permissions: ['client.record.read'],
          reason: 'deveria falhar',
        },
        admin,
      ),
    ).rejects.toThrow(/Somente um sócio/);
  });

  it('exige justificativa registrada', async () => {
    await expect(
      grantPermissions(
        {
          targetEmail: ADMIN_EMAIL,
          grantedByEmail: OWNER_EMAIL,
          allFinancial: true,
          reason: '   ',
        },
        admin,
      ),
    ).rejects.toThrow(/justificativa/);
  });

  it('um sócio concede e a permissão passa a valer', async () => {
    const result = await grantPermissions(
      {
        targetEmail: ADMIN_EMAIL,
        grantedByEmail: OWNER_EMAIL,
        allFinancial: true,
        reason: 'Concessão de teste do mecanismo ADR-005',
      },
      admin,
    );

    expect(result.granted).toHaveLength(FINANCIAL_PERMISSION_KEYS.length);

    const permissions = await effectivePermissions(adminId);
    for (const key of FINANCIAL_PERMISSION_KEYS) {
      expect(permissions.has(key)).toBe(true);
    }
  });

  it('a concessão fica registrada em audit_log com concedente e justificativa', async () => {
    const { rows } = await admin.query<{
      actor_user_id: string;
      action: string;
      after_state: { permissions?: string[]; reason?: string };
    }>(
      `SELECT actor_user_id, action, after_state
         FROM public.audit_log
        WHERE action = 'permission.granted'
          AND entity_id = $1
        ORDER BY created_at DESC
        LIMIT 1`,
      [adminId],
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]!.actor_user_id).toBe(ownerId);
    expect(rows[0]!.after_state.reason).toBe('Concessão de teste do mecanismo ADR-005');
    expect(rows[0]!.after_state.permissions).toHaveLength(
      FINANCIAL_PERMISSION_KEYS.length,
    );
  });

  it('a concessão é idempotente — repetir não duplica nem quebra', async () => {
    const before = await admin.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.user_permission_overrides WHERE user_id = $1',
      [adminId],
    );

    await grantPermissions(
      {
        targetEmail: ADMIN_EMAIL,
        grantedByEmail: OWNER_EMAIL,
        allFinancial: true,
        reason: 'Concessão repetida (idempotência)',
      },
      admin,
    );

    const after = await admin.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.user_permission_overrides WHERE user_id = $1',
      [adminId],
    );

    expect(after.rows[0]!.count).toBe(before.rows[0]!.count);
  });

  it('a revogação devolve o usuário ao escopo do papel', async () => {
    await admin.query(
      `UPDATE public.user_permission_overrides
          SET allowed = false, reason = 'Revogação de teste'
        WHERE user_id = $1`,
      [adminId],
    );

    const permissions = await effectivePermissions(adminId);
    for (const key of FINANCIAL_PERMISSION_KEYS) {
      expect(permissions.has(key)).toBe(false);
    }
  });

  it('recusa permissão que não existe no catálogo', async () => {
    await expect(
      grantPermissions(
        {
          targetEmail: ADMIN_EMAIL,
          grantedByEmail: OWNER_EMAIL,
          permissions: ['inexistente.permissao.fake'],
          reason: 'deveria falhar',
        },
        admin,
      ),
    ).rejects.toThrow(/inexistentes no catálogo/);
  });

  it('recusa conceder a si mesmo', async () => {
    await expect(
      grantPermissions(
        {
          targetEmail: OWNER_EMAIL,
          grantedByEmail: OWNER_EMAIL,
          allFinancial: true,
          reason: 'deveria falhar',
        },
        admin,
      ),
    ).rejects.toThrow(/redundante/);
  });

  it('o catálogo continua íntegro: toda chave financeira existe', () => {
    for (const key of FINANCIAL_PERMISSION_KEYS) {
      expect(PERMISSION_SET.has(key)).toBe(true);
    }
  });
});
