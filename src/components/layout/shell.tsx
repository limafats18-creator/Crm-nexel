'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Icon } from './icons';
import { Sidebar } from './sidebar';
import { signOut } from '@/app/actions/auth';
import type { NavItem } from '@/lib/navigation';

/**
 * Shell de navegação.
 *
 * O componente recebe os itens JÁ filtrados por permissão (o layout é um
 * Server Component e consulta o catálogo no servidor). O Client Component
 * cuida só da interação: abrir/fechar o menu no mobile, marcar o item
 * ativo, disparar o logout.
 */
export type ShellProps = {
  items: readonly NavItem[];
  variant: 'internal' | 'portal';
  user: {
    fullName: string | null;
    email: string;
    roleLabel: string;
  };
  children: React.ReactNode;
};

export function Shell({ items, variant, user, children }: ShellProps) {
  const pathname = usePathname() ?? '/';
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="flex min-h-dvh bg-bg">
      {/* Sidebar fixa — desktop */}
      <aside className="hidden w-[248px] shrink-0 lg:block">
        <div className="sticky top-0 h-dvh">
          <Sidebar items={items} activePath={pathname} variant={variant} user={user} />
        </div>
      </aside>

      {/* Sidebar deslizante — mobile */}
      {menuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Fechar menu"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <div className="absolute inset-y-0 left-0 w-[268px] shadow-lg">
            <Sidebar
              items={items}
              activePath={pathname}
              variant={variant}
              user={user}
              onNavigate={() => setMenuOpen(false)}
            />
          </div>
        </div>
      ) : null}

      {/* Coluna principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-bg/85 px-4 backdrop-blur-md sm:px-6">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir menu"
            className="grid h-9 w-9 place-items-center rounded-md text-text-muted transition-colors hover:bg-surface-2 hover:text-text lg:hidden"
          >
            <Icon name="menu" />
          </button>

          <div className="min-w-0 flex-1">
            <p className="truncate-1 text-[13px] text-text-muted">
              {variant === 'portal' ? 'Portal do cliente' : 'NEXEL · Operação'}
            </p>
          </div>

          <form action={signOut}>
            <button
              type="submit"
              className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
            >
              <Icon name="logout" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </form>
        </header>

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}

/**
 * Cabeçalho de página, reutilizado nas rotas internas e no portal.
 */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-[22px] font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-1 text-[13px] text-text-muted">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** Link de retorno, usado no topo de uma página de detalhe. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="mb-3 inline-flex items-center gap-1.5 text-[13px] text-text-muted transition-colors hover:text-text"
    >
      <span aria-hidden>←</span>
      {children}
    </Link>
  );
}
