import type { Metadata } from 'next';
import { requireInternal } from '@/lib/auth/session';
import { listClients } from '@/lib/db/demands';
import { PageHeader } from '@/components/layout/shell';
import { EmptyState } from '@/components/layout/empty-state';
import { Card, CardBody } from '@/components/ui/card';
import { Badge, StatusDot } from '@/components/ui/badge';

export const metadata: Metadata = { title: 'Clientes' };

const STATUS_TONE = {
  active: 'success',
  prospect: 'info',
  inactive: 'neutral',
  churned: 'danger',
} as const;

export default async function ClientsPage() {
  await requireInternal('/app/clientes');

  const clients = await listClients();

  return (
    <>
      <PageHeader
        title="Clientes"
        description="Empresas clientes. A listagem já vem filtrada pela política de acesso do banco."
      />

      <Card>
        <CardBody>
          {clients.length === 0 ? (
            <EmptyState
              title="Nenhum cliente visível"
              description="Sua conta não tem acesso a nenhum cadastro de cliente. Clientes aparecem para papéis internos; no portal, o cliente enxerga apenas a própria empresa."
            />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {clients.map((client) => {
                const status = client.status as string;
                return (
                  <li
                    key={client.id}
                    className="rounded-lg border border-border bg-surface-2 px-4 py-3.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 flex-1 truncate-1 text-[14px] font-medium text-text">
                        {client.name}
                      </p>
                      <StatusDot tone={STATUS_TONE[status as keyof typeof STATUS_TONE] ?? 'neutral'} />
                    </div>
                    {client.legal_name ? (
                      <p className="mt-0.5 truncate-1 text-[12px] text-text-subtle">
                        {client.legal_name}
                      </p>
                    ) : null}
                    <div className="mt-3 flex items-center gap-2">
                      <Badge tone={STATUS_TONE[status as keyof typeof STATUS_TONE] ?? 'neutral'}>
                        {status}
                      </Badge>
                      {client.segment ? (
                        <span className="truncate-1 text-[12px] text-text-muted">
                          {client.segment}
                        </span>
                      ) : null}
                    </div>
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
