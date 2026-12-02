import { redirect } from 'next/navigation';
import { requireClient } from '@/lib/auth/session';
import { getUserPermissions } from '@/lib/permissions';
import { PORTAL_NAV } from '@/lib/navigation';
import { ROLE_LABELS } from '@/lib/permissions/catalog';
import { Shell } from '@/components/layout/shell';

/**
 * Portal do cliente.
 *
 * Guard: somente papel `client`. Um usuário interno que cair aqui volta ao
 * app. A lista de itens do menu é derivada das permissões reais — o cliente
 * só enxerga o que o catálogo lhe concede.
 */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireClient('/portal');
  if (user.role !== 'client') redirect('/app');

  const permissions = await getUserPermissions(user.id);
  const items = PORTAL_NAV.filter((item) => permissions.has(item.permission));

  return (
    <Shell
      items={items}
      variant="portal"
      user={{
        fullName: user.fullName,
        email: user.email,
        roleLabel: ROLE_LABELS[user.role],
      }}
    >
      {children}
    </Shell>
  );
}
