import Link from 'next/link';
import { Icon } from './icons';
import { INTERNAL_NAV, NAV_GROUPS, PORTAL_NAV, type NavItem } from '@/lib/navigation';

/**
 * Sidebar.
 *
 * Recebe APENAS os itens já filtrados pelo servidor. O filtro acontece no
 * layout (Server Component), que consulta as permissões do usuário — o
 * componente de cliente nunca decide o que ver.
 */
export type SidebarProps = {
  /** Itens já filtrados pelo servidor — o cliente nunca decide o que ver. */
  items: readonly NavItem[];
  activePath: string;
  variant: 'internal' | 'portal';
  user: {
    fullName: string | null;
    email: string;
    roleLabel: string;
  };
  onNavigate?: () => void;
};

function isActive(item: NavItem, activePath: string): boolean {
  if (item.href === activePath) return true;
  // Itens sem filhos não têm sub-rotas: "/" não casa com "/app/clientes".
  return activePath.startsWith(`${item.href}/`);
}

export function Sidebar({ items, activePath, variant, user, onNavigate }: SidebarProps) {
  const groups = NAV_GROUPS.map((group) => ({
    group,
    items: items.filter((item) => item.group === group.id),
  })).filter((entry) => entry.items.length > 0);

  return (
    <nav
      aria-label="Navegação principal"
      className="flex h-full flex-col border-r border-border bg-surface"
    >
      {/* Marca */}
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border px-4">
        <span className="grid h-7 w-7 place-items-center rounded-md bg-brand text-[13px] font-bold text-brand-ink">
          N
        </span>
        <span className="font-display text-[15px] font-semibold tracking-tight">
          NEXEL
          {variant === 'portal' ? (
            <span className="ml-1.5 text-[11px] font-normal text-text-subtle">Portal</span>
          ) : null}
        </span>
      </div>

      {/* Itens */}
      <div className="flex-1 overflow-y-auto px-3 py-4">
        {groups.map(({ group, items: groupItems }) => (
          <div key={group.id} className="mb-5 last:mb-0">
            <p className="mb-1.5 px-2.5 text-[10px] font-medium uppercase tracking-[0.12em] text-text-subtle">
              {group.label}
            </p>
            <ul className="flex flex-col gap-0.5">
              {groupItems.map((item) => {
                const active = isActive(item, activePath);
                const disabled = !item.available;

                return (
                  <li key={item.href}>
                    {disabled ? (
                      <span
                        aria-disabled="true"
                        title="Módulo previsto para uma fase posterior"
                        className="flex cursor-not-allowed items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-text-subtle"
                      >
                        <Icon name={item.icon as never} className="shrink-0 opacity-60" />
                        <span className="truncate-1">{item.label}</span>
                        <span className="ml-auto rounded bg-surface-2 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-text-subtle">
                          Breve
                        </span>
                      </span>
                    ) : (
                      <Link
                        href={item.href}
                        {...(onNavigate ? { onClick: onNavigate } : {})}
                        aria-current={active ? 'page' : undefined}
                        className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] transition-colors ${
                          active
                            ? 'bg-brand/10 font-medium text-brand'
                            : 'text-text-muted hover:bg-surface-2 hover:text-text'
                        }`}
                      >
                        <Icon name={item.icon as never} className="shrink-0" />
                        <span className="truncate-1">{item.label}</span>
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      {/* Usuário */}
      <div className="shrink-0 border-t border-border px-4 py-3">
        <p className="truncate-1 text-[13px] font-medium text-text">
          {user.fullName ?? user.email}
        </p>
        <p className="truncate-1 text-[11px] text-text-subtle">
          {user.roleLabel} · {user.email}
        </p>
      </div>
    </nav>
  );
}

export { INTERNAL_NAV, PORTAL_NAV };
