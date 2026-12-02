import type { Metadata } from 'next';
import { requireInternal } from '@/lib/auth/session';
import { canCurrentUser } from '@/lib/permissions';
import { getDemandCounts, getDemandByStage, getInvoiceSummary } from '@/lib/db/stats';
import { listDemands } from '@/lib/db/demands';
import { PageHeader } from '@/components/layout/shell';
import { StatCard } from '@/components/layout/stat-card';
import { EmptyState } from '@/components/layout/empty-state';
import { Card, CardHeader, CardBody } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/layout/icons';
import { formatCurrency, formatDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Dashboard' };

const PRIORITY_TONE = {
  urgent: 'danger',
  high: 'warning',
  normal: 'neutral',
  low: 'neutral',
} as const;

export default async function DashboardPage() {
  const user = await requireInternal('/app');

  const [counts, byStage, invoices, recent, canSeeFinance] = await Promise.all([
    getDemandCounts(),
    getDemandByStage(),
    getInvoiceSummary(),
    listDemands({ limit: 8 }),
    canCurrentUser('invoice.record.financial'),
  ]);

  const firstName = user.fullName?.split(' ')[0] ?? 'tudo certo';

  return (
    <>
      <PageHeader
        title={`Olá, ${firstName}`}
        description="Panorama das demandas visíveis para você. Os números respeitam seu escopo de acesso."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Demandas"
          value={counts.total}
          hint="Visíveis para o seu perfil"
          icon={<Icon name="inbox" />}
        />
        <StatCard
          label="Em andamento"
          value={counts.emAndamento}
          hint="Etapas não terminais"
          tone="brand"
        />
        <StatCard
          label="Atrasadas"
          value={counts.atrasadas}
          hint="Prazo vencido e não concluída"
          tone={counts.atrasadas > 0 ? 'danger' : 'neutral'}
        />
        <StatCard
          label="Sem responsável"
          value={counts.semResponsavel}
          hint="Aguardando atribuição"
          tone={counts.semResponsavel > 0 ? 'warning' : 'neutral'}
        />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_360px]">
        {/* Distribuição por etapa */}
        <Card>
          <CardHeader
            title="Demandas por etapa"
            description="Somatório das demandas que você pode ver"
          />
          <CardBody>
            {byStage.every((stage) => stage.total === 0) ? (
              <EmptyState
                title="Nenhuma demanda visível"
                description="Não há demandas no seu escopo de acesso. Se isso parece errado, verifique se você está atribuído às demandas ou se o cliente foi vinculado à sua conta."
              />
            ) : (
              <ul className="flex flex-col gap-3">
                {byStage.map((stage) => {
                  const max = Math.max(...byStage.map((s) => s.total), 1);
                  const pct = Math.round((stage.total / max) * 100);
                  return (
                    <li key={stage.id} className="flex items-center gap-3">
                      <span className="w-[120px] shrink-0 truncate-1 text-[13px] text-text-muted">
                        {stage.name}
                      </span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                        <span
                          className="block h-full rounded-full bg-brand"
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                      <span className="tabular w-8 shrink-0 text-right text-[13px] font-medium text-text">
                        {stage.total}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>

        {/* Financeiro — só aparece com a permissão (ADR-005) */}
        {canSeeFinance ? (
          <Card>
            <CardHeader title="Financeiro" description="Faturas visíveis e em aberto" />
            <CardBody>
              <p className="tabular font-display text-[26px] font-semibold leading-none">
                {formatCurrency(invoices.totalAberto)}
              </p>
              <p className="mt-1.5 text-[12px] text-text-muted">Total em aberto</p>
              <dl className="mt-5 flex flex-col gap-2.5 border-t border-border pt-4 text-[13px]">
                <div className="flex items-center justify-between">
                  <dt className="text-text-muted">Faturas</dt>
                  <dd className="tabular font-medium">{invoices.count}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-text-muted">Em atraso</dt>
                  <dd
                    className={`tabular font-medium ${
                      invoices.totalVencido > 0 ? 'text-danger' : ''
                    }`}
                  >
                    {formatCurrency(invoices.totalVencido)}
                  </dd>
                </div>
              </dl>
            </CardBody>
          </Card>
        ) : (
          <Card>
            <CardHeader title="Financeiro" description="Acesso restrito" />
            <CardBody>
              <p className="text-[13px] leading-relaxed text-text-muted">
                Sua conta não possui permissão financeira. A exibição deste painel depende de
                uma concessão explícita de um sócio — o sistema não a presume.
              </p>
            </CardBody>
          </Card>
        )}
      </div>

      {/* Demandas recentes */}
      <Card className="mt-6">
        <CardHeader title="Demandas recentes" description="Últimas atualizadas no seu escopo" />
        <CardBody>
          {recent.length === 0 ? (
            <EmptyState
              title="Nada por aqui ainda"
              description="Nenhuma demanda visível para o seu perfil no momento."
            />
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {recent.map((demand) => {
                const stage = byStage.find((s) => s.id === demand.stage_id);
                return (
                  <li key={demand.id} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                    <span className="tabular w-16 shrink-0 font-mono text-[12px] text-text-subtle">
                      {demand.code}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate-1 text-[13px] text-text">{demand.title}</span>
                      {demand.due_date ? (
                        <span className="text-[11px] text-text-subtle">
                          Prazo {formatDate(demand.due_date)}
                        </span>
                      ) : null}
                    </span>
                    <Badge tone={PRIORITY_TONE[demand.priority as keyof typeof PRIORITY_TONE] ?? 'neutral'}>
                      {demand.priority}
                    </Badge>
                    {stage ? (
                      <span className="hidden w-[130px] shrink-0 truncate-1 text-right text-[12px] text-text-muted sm:block">
                        {stage.name}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>
    </>
  );
}
