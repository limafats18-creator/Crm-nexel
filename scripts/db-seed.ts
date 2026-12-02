/**
 * Seed de dados de REFERÊNCIA — nunca dados fictícios de negócio.
 *
 * O que é seed (determinístico, versionado, vale em qualquer ambiente):
 *   · catálogo de permissões (materializado do catálogo TypeScript)
 *   · concessões de papel (materializadas do catálogo TypeScript)
 *   · organização da Nexel
 *   · etapas padrão do workflow + matriz de transições
 *
 * O que NÃO é seed (dados de negócio):
 *   · clientes, contatos, demandas, contratos, faturas — criados pela
 *     operação real da agência. Este script não inventa nenhum.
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

const DEFAULT_WORKFLOW_STAGES = [
  { key: 'solicitacao', name: 'Solicitação', color: '#9A9AA3', position: 1, is_initial: true, is_terminal: false, requires_approval: false, blocks_client: false, can_release: false, default_sla_hours: 24 },
  { key: 'planejamento', name: 'Planejamento', color: '#8AB4F8', position: 2, is_initial: false, is_terminal: false, requires_approval: false, blocks_client: false, can_release: false, default_sla_hours: 48 },
  { key: 'producao', name: 'Produção', color: '#C6F432', position: 3, is_initial: false, is_terminal: false, requires_approval: false, blocks_client: true, can_release: false, default_sla_hours: 120 },
  { key: 'edicao', name: 'Edição', color: '#A78BFA', position: 4, is_initial: false, is_terminal: false, requires_approval: false, blocks_client: true, can_release: false, default_sla_hours: 72 },
  { key: 'revisao', name: 'Revisão interna', color: '#F59E0B', position: 5, is_initial: false, is_terminal: false, requires_approval: true, blocks_client: true, can_release: false, default_sla_hours: 24 },
  { key: 'aprovacao', name: 'Aprovação do cliente', color: '#34D399', position: 6, is_initial: false, is_terminal: false, requires_approval: true, blocks_client: false, can_release: true, default_sla_hours: 72 },
  { key: 'conclusao', name: 'Conclusão', color: '#6B7280', position: 7, is_initial: false, is_terminal: true, requires_approval: false, blocks_client: false, can_release: false, default_sla_hours: null },
] as const;

async function seed(): Promise<void> {
  const env = loadEnv();
  const client = new Client({ connectionString: env.DATABASE_URL });
  await client.connect();

  try {
    await client.query('BEGIN');

    // -------------------------------------------------------------------------
    // 1. Organização da Nexel
    // -------------------------------------------------------------------------
    // Idempotente: busca pelo slug antes de inserir.
    const { rows: orgRows } = await client.query<{ id: string }>(
      'SELECT id FROM public.organizations WHERE slug = $1',
      ['nexel'],
    );
    let organizationId = orgRows[0]?.id;
    if (!organizationId) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO public.organizations (name, slug, timezone, currency)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        ['Nexel', 'nexel', 'America/Sao_Paulo', 'BRL'],
      );
      organizationId = rows[0]!.id;
      console.log(`  + organização "${rows[0]!.id}"`);
    } else {
      console.log(`  = organização já existe (${organizationId})`);
    }

    // -------------------------------------------------------------------------
    // 2. Catálogo de permissões (materializado do catálogo TypeScript)
    // -------------------------------------------------------------------------
    for (const permission of PERMISSIONS) {
      await client.query(
        `INSERT INTO public.permissions (key, module, resource, action, label, description)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (key) DO UPDATE
           SET module = EXCLUDED.module,
               resource = EXCLUDED.resource,
               action = EXCLUDED.action,
               label = EXCLUDED.label,
               description = EXCLUDED.description`,
        [
          permission.key,
          permission.module,
          permission.resource,
          permission.action,
          permission.label,
          permission.description,
        ],
      );
    }
    console.log(`  = ${PERMISSIONS.length} permissões no catálogo`);

    // -------------------------------------------------------------------------
    // 3. Concessões por papel
    // -------------------------------------------------------------------------
    // Remove concessões que saíram do catálogo, para que o banco reflita
    // exatamente o que o TypeScript define.
    const allKeys = PERMISSIONS.map((p) => p.key);
    await client.query(
      `DELETE FROM public.role_permissions WHERE permission_key <> ALL($1::text[])`,
      [allKeys],
    );

    let grantCount = 0;
    for (const role of ROLES) {
      const permissions = ROLE_PERMISSIONS[role];
      // Remove o que não pertence mais a este papel.
      await client.query(
        `DELETE FROM public.role_permissions
         WHERE role = $1 AND permission_key <> ALL($2::text[])`,
        [role, permissions],
      );

      for (const key of permissions) {
        const result = await client.query(
          `INSERT INTO public.role_permissions (role, permission_key, allowed)
           VALUES ($1, $2, true)
           ON CONFLICT (role, permission_key) DO UPDATE SET allowed = true`,
          [role, key],
        );
        grantCount += result.rowCount ?? 0;
      }
    }
    console.log(`  = ${grantCount} concessões por papel`);

    // -------------------------------------------------------------------------
    // 4. Etapas padrão do workflow
    // -------------------------------------------------------------------------
    for (const stage of DEFAULT_WORKFLOW_STAGES) {
      await client.query(
        `INSERT INTO public.workflow_stages (
            organization_id, key, name, color, position, is_initial, is_terminal,
            requires_approval, blocks_client, can_release, default_sla_hours
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (organization_id, key) DO UPDATE
           SET name = EXCLUDED.name,
               color = EXCLUDED.color,
               position = EXCLUDED.position,
               is_initial = EXCLUDED.is_initial,
               is_terminal = EXCLUDED.is_terminal,
               requires_approval = EXCLUDED.requires_approval,
               blocks_client = EXCLUDED.blocks_client,
               can_release = EXCLUDED.can_release,
               default_sla_hours = EXCLUDED.default_sla_hours`,
        [
          organizationId,
          stage.key,
          stage.name,
          stage.color,
          stage.position,
          stage.is_initial,
          stage.is_terminal,
          stage.requires_approval,
          stage.blocks_client,
          stage.can_release,
          stage.default_sla_hours,
        ],
      );
    }
    console.log(`  = ${DEFAULT_WORKFLOW_STAGES.length} etapas de workflow`);

    // -------------------------------------------------------------------------
    // 5. Matriz de transições
    // -------------------------------------------------------------------------
    // Fluxo linear padrão: cada etapa pode avançar para a seguinte, e a
    // última pode voltar para a etapa de edição (refazer). O sócio edita
    // essa matriz em Configurações › Workflow.
    const { rows: stages } = await client.query<{ id: string; key: string }>(
      `SELECT id, key FROM public.workflow_stages
       WHERE organization_id = $1 ORDER BY position`,
      [organizationId],
    );

    await client.query('DELETE FROM public.workflow_transitions');
    for (let i = 0; i < stages.length - 1; i += 1) {
      const from = stages[i]!;
      const to = stages[i + 1]!;
      await client.query(
        `INSERT INTO public.workflow_transitions
           (stage_id, to_stage_id, allowed_roles, requires_comment, requires_approval, position)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (stage_id, to_stage_id) DO UPDATE
           SET allowed_roles = EXCLUDED.allowed_roles,
               requires_comment = EXCLUDED.requires_comment,
               requires_approval = EXCLUDED.requires_approval,
               position = EXCLUDED.position`,
        [
          from.id,
          to.id,
          ['owner', 'admin', 'editor'],
          // Aprovação exige comentário do solicitante/revisor.
          to.key === 'aprovacao' || to.key === 'revisao',
          to.key === 'aprovacao',
          i,
        ],
      );
    }
    console.log(`  = ${stages.length - 1} transições de workflow`);

    await client.query('COMMIT');
    console.log('\nSeed concluído.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

if (isMainModule(import.meta.url)) {
  loadEnv();
  console.log('Aplicando seed de referência...');
  seed()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(`\n${(error as Error).message}`);
      process.exit(1);
    });
}
