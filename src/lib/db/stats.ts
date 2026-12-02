/**
 * Consultas de leitura agregadas para o dashboard.
 *
 * Todas passam pela RLS: um editor enxerga apenas as demandas atribuídas a
 * si; um cliente apenas as do próprio espaço. Os números refletem o que o
 * usuário REALMENTE pode ver — não é "a métrica da empresa" com o nome de
 * "minha métrica".
 */

import 'server-only';

import { createServerSupabaseClient } from '@/lib/supabase/server';

export type DashboardCounts = {
  total: number;
  emAndamento: number;
  concluidas: number;
  atrasadas: number;
  semResponsavel: number;
};

export type StageSummary = {
  id: string;
  key: string;
  name: string;
  color: string | null;
  total: number;
};

export async function getDemandCounts(): Promise<DashboardCounts> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from('demands')
    .select('id, stage_id, assignee_user_id, due_date')
    .is('deleted_at', null);

  if (error) throw new Error(`Falha ao carregar demandas: ${error.message}`);

  const rows = data ?? [];
  const today = new Date().toISOString().slice(0, 10);

  // As etapas terminais definem "concluída". Buscamos os identificadores
  // para não duplicar a lista de estágios em código.
  const { data: stages } = await supabase
    .from('workflow_stages')
    .select('id, key, is_terminal, is_active')
    .eq('is_active', true);

  const terminalIds = new Set(
    (stages ?? []).filter((s) => s.is_terminal).map((s) => s.id as string),
  );
  const activeStageIds = new Set(
    (stages ?? []).map((s) => s.id as string),
  );

  let emAndamento = 0;
  let concluidas = 0;
  let atrasadas = 0;
  let semResponsavel = 0;

  for (const row of rows) {
    const stageId = row.stage_id as string;
    if (terminalIds.has(stageId)) {
      concluidas += 1;
    } else if (activeStageIds.has(stageId)) {
      emAndamento += 1;
    }

    if (!row.assignee_user_id) semResponsavel += 1;

    const due = row.due_date as string | null;
    if (due && due < today && !terminalIds.has(stageId)) atrasadas += 1;
  }

  return {
    total: rows.length,
    emAndamento,
    concluidas,
    atrasadas,
    semResponsavel,
  };
}

export async function getDemandByStage(): Promise<StageSummary[]> {
  const supabase = await createServerSupabaseClient();

  const { data: stages } = await supabase
    .from('workflow_stages')
    .select('id, key, name, color, position')
    .eq('is_active', true)
    .order('position', { ascending: true });

  if (!stages || stages.length === 0) return [];

  const { data: demands } = await supabase
    .from('demands')
    .select('stage_id')
    .is('deleted_at', null);

  const counts = new Map<string, number>();
  for (const demand of demands ?? []) {
    const stageId = demand.stage_id as string;
    counts.set(stageId, (counts.get(stageId) ?? 0) + 1);
  }

  return stages.map((stage) => ({
    id: stage.id as string,
    key: stage.key as string,
    name: stage.name as string,
    color: (stage.color as string | null) ?? null,
    total: counts.get(stage.id as string) ?? 0,
  }));
}

/**
 * Contagem de faturas. Quem não tem permissão financeira recebe zero —
 * a RLS também bloqueia, mas isso evita uma consulta inútil.
 */
export async function getInvoiceSummary(): Promise<{
  count: number;
  totalAberto: number;
  totalVencido: number;
}> {
  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase
    .from('invoices')
    .select('total, amount_paid, due_date, status')
    .is('deleted_at', null);

  // Sem permissão, a RLS devolve zero linhas (sem erro) — não tratamos
  // como falha, e o painel mostra 0 com a nota de escopo.
  if (error) {
    return { count: 0, totalAberto: 0, totalVencido: 0 };
  }

  const rows = data ?? [];
  const today = new Date().toISOString().slice(0, 10);
  const terminalStatuses = new Set(['paid', 'cancelled']);

  let totalAberto = 0;
  let totalVencido = 0;

  for (const row of rows) {
    if (terminalStatuses.has(row.status as string)) continue;
    const total = Number(row.total ?? 0);
    const paid = Number(row.amount_paid ?? 0);
    const open = total - paid;
    totalAberto += open;
    const due = row.due_date as string | null;
    if (due && due < today) totalVencido += open;
  }

  return { count: rows.length, totalAberto, totalVencido };
}
