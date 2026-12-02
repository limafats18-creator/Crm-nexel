import type { Metadata } from 'next';
import { requireClient } from '@/lib/auth/session';
import { listDemands } from '@/lib/db/demands';
import { PageHeader } from '@/components/layout/shell';
import { EmptyState } from '@/components/layout/empty-state';
import { Card, CardBody } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Minhas solicitações' };

export default async function PortalRequestsPage() {
  await requireClient('/portal/solicitacoes');

  const demands = await listDemands({ limit: 100 });

  return (
    <>
      <PageHeader
        title="Minhas solicitações"
        description="Todas as solicitações abertas pela sua empresa, com o prazo de cada uma."
      />

      <Card>
        <CardBody>
          {demands.length === 0 ? (
            <EmptyState
              title="Nenhuma solicitação ainda"
              description="Quando sua empresa abrir uma solicitação, ela aparece aqui com o status de produção."
            />
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {demands.map((demand) => (
                <li key={demand.id} className="flex flex-wrap items-center gap-3 py-3.5 first:pt-0 last:pb-0">
                  <span className="tabular w-16 shrink-0 font-mono text-[12px] text-text-subtle">
                    {demand.code}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate-1 text-[13px] text-text">{demand.title}</span>
                    {demand.description ? (
                      <span className="block truncate-1 text-[12px] text-text-muted">
                        {demand.description}
                      </span>
                    ) : null}
                  </span>
                  <Badge tone="neutral">{demand.type}</Badge>
                  <span className="tabular w-24 shrink-0 text-right text-[12px] text-text-muted">
                    {formatDate(demand.due_date)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </>
  );
}
