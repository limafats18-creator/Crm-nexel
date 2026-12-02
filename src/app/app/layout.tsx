import { redirect } from 'next/navigation';
import { requireInternal } from '@/lib/auth/session';
import { getUserPermissions } from '@/lib/permissions';
import { INTERNAL_NAV } from '@/lib/navigation';
import { ROLE_LABELS } from '@/lib/permissions/catalog';
import { Shell } from '@/components/layout/shell';

/**
 * Shell interno (equipe).
 *
 * Guard: só papéis internos. Um cliente que cair aqui é devolvido ao portal.
 *
 * A navegação é filtrada pelas permissões reais do usuário — o menu e os
 * guards de rota leem a mesma fonte (o catálogo), então não divergem.
 */
export default async function InternalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireInternal('/app');
  if (user.role === 'client') redirect('/portal');

  const permissions = await getUserPermissions(user.id);
  const items = INTERNAL_NAV.filter((item) => permissions.has(item.permission));

  return (
    <Shell
      items={items}
      variant="internal"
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
