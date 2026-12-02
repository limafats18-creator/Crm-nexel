import type { Metadata } from 'next';
import { requireClient } from '@/lib/auth/session';
import { listDemands, listClients } from '@/lib/db/demands';
import { getDemandCounts } from '@/lib/db/stats';
import { PageHeader } from '@/components/layout/shell';
import { StatCard } from '@/components/layout/stat-card';
import { EmptyState } from '@/components/layout/empty-state';
import { Card, CardHeader, CardBody } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Painel' };

const PRIORITY_TONE = {
  urgent: 'danger',
  high: 'warning',
  normal: 'neutral',
  low: 'neutral',
} as const;

export default async function PortalHomePage() {
  await requireClient('/portal');

  const [counts, demands, clients] = await Promise.all([
    getDemandCounts(),
    listDemands({ limit: 6 }),
    listClients(),
  ]);

  // O cliente enxerga apenas a própria empresa — a RLS garante. Este nome
  // é apenas para exibição.
  const companyName = clients[0]?.name ?? 'sua empresa';

  return (
    <>
      <PageHeader
        title={companyName}
        description="Acompanhe suas solicitações, entregas em andamento e prazos."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard label="Solicitações" value={counts.total} hint="No seu espaço" />
        <StatCard
          label="Em andamento"
          value={counts.emAndamento}
          tone="brand"
          hint="Sendo produzidas"
        />
        <StatCard
          label="Entregues"
          value={counts.concluidas}
          tone="success"
          hint="Concluídas"
        />
      </div>

      <Card className="mt-6">
        <CardHeader title="Solicitações recentes" description="Atualizadas mais recentemente" />
        <CardBody>
          {demands.length === 0 ? (
            <EmptyState
              title="Nenhuma solicitação"
              description="Você ainda não abriu nenhuma solicitação. Use “Minhas solicitações” para abrir uma."
            />
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {demands.map((demand) => (
                <li key={demand.id} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate-1 text-[13px] text-text">{demand.title}</span>
                    <span className="tabular text-[11px] text-text-subtle">
                      {demand.code}
                      {demand.due_date ? ` · prazo ${formatDate(demand.due_date)}` : ''}
                    </span>
                  </span>
                  <Badge
                    tone={PRIORITY_TONE[demand.priority as keyof typeof PRIORITY_TONE] ?? 'neutral'}
                  >
                    {demand.priority}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </>
  );
}
