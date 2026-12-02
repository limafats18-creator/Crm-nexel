/**
 * DAL — Camada de acesso a dados.
 *
 * REGRA ESTRUTURAL (docs/01 §2): este é o ÚNICO lugar do projeto que fala
 * com o Supabase/Postgres. Nenhum componente consulta o banco diretamente.
 *
 * A segurança tem três camadas (docs/02):
 *   1. RLS no Postgres — a fonte da verdade;
 *   2. estes repositórios — filtros de escopo explícitos (defesa em profundidade);
 *   3. UI — apenas conveniência.
 *
 * Os repositórios sempre usam o cliente com a SESSÃO do usuário, nunca o
 * `service_role`. Assim, a RLS se aplica mesmo que o filtro do repositório
 * falhe.
 */

import 'server-only';

import { createServerSupabaseClient } from '@/lib/supabase/server';
import type { Database } from '@/lib/supabase/database.types';

type Tables = Database['public']['Tables'];

/** Colunas de demanda expostas ao app. Uma fonte só, tipada. */
const DEMAND_COLUMNS =
  'id, client_id, code, title, description, type, priority, stage_id, source, assignee_user_id, due_date, position, client_visible, created_at, updated_at' as const;

export type DemandRow = Pick<
  Tables['demands']['Row'],
  | 'id'
  | 'client_id'
  | 'code'
  | 'title'
  | 'description'
  | 'type'
  | 'priority'
  | 'stage_id'
  | 'source'
  | 'assignee_user_id'
  | 'due_date'
  | 'position'
  | 'client_visible'
  | 'created_at'
  | 'updated_at'
>;

export type DemandFilters = {
  clientId?: string;
  assigneeId?: string;
  stageId?: string;
  priority?: Tables['demands']['Row']['priority'];
  search?: string;
  limit?: number;
  offset?: number;
};

/**
 * Lista demandas visíveis ao usuário.
 *
 * NÃO filtra por organização aqui de propósito: a RLS já aplica o escopo
 * por `client_id` e por atribuição. Filtrar de novo na aplicação poderia
 * apenas mascarar um problema de policy — o filtro de segurança real está
 * no banco, e o teste de isolamento prova isso.
 */
export async function listDemands(filters: DemandFilters = {}): Promise<DemandRow[]> {
  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from('demands')
    .select(DEMAND_COLUMNS)
    .is('deleted_at', null)
    .order('position', { ascending: true })
    .limit(filters.limit ?? 50);

  if (filters.clientId) query = query.eq('client_id', filters.clientId);
  if (filters.assigneeId) query = query.eq('assignee_user_id', filters.assigneeId);
  if (filters.stageId) query = query.eq('stage_id', filters.stageId);
  if (filters.priority) query = query.eq('priority', filters.priority);
  if (filters.search) query = query.ilike('title', `%${filters.search}%`);
  if (filters.offset) {
    const limit = filters.limit ?? 50;
    query = query.range(filters.offset, filters.offset + limit - 1);
  }

  const { data, error } = await query;
  if (error) throw new Error(`Falha ao listar demandas: ${error.message}`);

  return (data ?? []) as DemandRow[];
}

/** Busca uma demanda por id. Retorna null se não existir ou não for visível. */
export async function getDemand(id: string): Promise<DemandRow | null> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from('demands')
    .select(DEMAND_COLUMNS)
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) throw new Error(`Falha ao buscar demanda: ${error.message}`);
  return (data as DemandRow | null) ?? null;
}

/** Lista as etapas de workflow ativas, ordenadas. */
export async function listWorkflowStages() {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from('workflow_stages')
    .select(
      'id, key, name, color, position, is_initial, is_terminal, requires_approval, blocks_client, can_release, default_sla_hours',
    )
    .eq('is_active', true)
    .order('position', { ascending: true });

  if (error) throw new Error(`Falha ao listar etapas: ${error.message}`);
  return data ?? [];
}

/** Lista os clientes visíveis ao usuário. */
export async function listClients() {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from('clients')
    .select('id, name, legal_name, status, segment, logo_file_id, created_at')
    .is('deleted_at', null)
    .order('name', { ascending: true });

  if (error) throw new Error(`Falha ao listar clientes: ${error.message}`);
  return data ?? [];
}

/**
 * Lista as faturas visíveis ao usuário.
 *
 * A RLS exige `invoice.record.read` E `invoice.record.financial` — por isso
 * editor e administrador técnico recebem lista vazia, e não erro.
 */
export async function listInvoices(limit = 50) {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from('invoices')
    .select('id, client_id, number, source, status, issue_date, due_date, total, amount_paid')
    .is('deleted_at', null)
    .order('due_date', { ascending: true })
    .limit(limit);

  if (error) throw new Error(`Falha ao listar faturas: ${error.message}`);
  return data ?? [];
}
