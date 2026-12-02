/**
 * Navegação do sistema — derivada do catálogo de permissões.
 *
 * Cada item declara a permissão que o exige. A UI filtra os itens por essa
 * permissão; o servidor valida a MESMA permissão ao proteger a rota. Menu e
 * guard nunca divergem, porque ambos leem a mesma fonte.
 *
 * Rotas ainda não implementadas na Fase 0 continuam declaradas aqui, mas
 * marcadas `available: false` — elas aparecem no menu com estado "em
 * breve" e não leva a uma tela vazia enganosa.
 */

import type { PermissionKey } from '@/lib/permissions/catalog';

export type NavGroupId = 'operacao' | 'gestao' | 'financeiro' | 'sistema';

export type NavItem = {
  href: string;
  label: string;
  /** Ícone: nome do símbolo (glifos inline, sem dependência externa). */
  icon: string;
  /** Permissão exigida para ver e acessar o item. */
  permission: PermissionKey;
  /** Se o item está pronto na Fase 0. */
  available: boolean;
  /** Grupo de navegação (seção do menu). */
  group: NavGroupId;
};

export type NavGroup = {
  id: NavGroupId;
  label: string;
};

export const NAV_GROUPS: readonly NavGroup[] = [
  { id: 'operacao', label: 'Operação' },
  { id: 'gestao', label: 'Gestão' },
  { id: 'financeiro', label: 'Financeiro' },
  { id: 'sistema', label: 'Sistema' },
] as const;

export const INTERNAL_NAV: readonly NavItem[] = [
  {
    href: '/app',
    label: 'Dashboard',
    icon: 'grid',
    permission: 'demand.record.read',
    available: true,
    group: 'operacao',
  },
  {
    href: '/app/crm',
    label: 'CRM',
    icon: 'funnel',
    permission: 'crm.lead.read',
    available: false,
    group: 'operacao',
  },
  {
    href: '/app/clientes',
    label: 'Clientes',
    icon: 'users',
    permission: 'client.record.read',
    available: true,
    group: 'operacao',
  },
  {
    href: '/app/projetos',
    label: 'Projetos',
    icon: 'folder',
    permission: 'project.record.read',
    available: false,
    group: 'operacao',
  },
  {
    href: '/app/demandas',
    label: 'Demandas',
    icon: 'inbox',
    permission: 'demand.record.read',
    available: true,
    group: 'operacao',
  },
  {
    href: '/app/producao',
    label: 'Produção',
    icon: 'layers',
    permission: 'production.piece.read',
    available: false,
    group: 'operacao',
  },
  {
    href: '/app/arquivos',
    label: 'Arquivos',
    icon: 'file',
    permission: 'file.record.read',
    available: false,
    group: 'operacao',
  },
  {
    href: '/app/calendario',
    label: 'Calendário',
    icon: 'calendar',
    permission: 'calendar.event.read',
    available: false,
    group: 'operacao',
  },
  {
    href: '/app/equipe',
    label: 'Equipe',
    icon: 'team',
    permission: 'team.member.read',
    available: false,
    group: 'gestao',
  },
  {
    href: '/app/contratos',
    label: 'Contratos',
    icon: 'doc',
    permission: 'contract.record.read',
    available: false,
    group: 'gestao',
  },
  {
    href: '/app/onboarding',
    label: 'Onboarding',
    icon: 'clipboard',
    permission: 'onboarding.template.manage',
    available: false,
    group: 'gestao',
  },
  {
    href: '/app/financeiro',
    label: 'Receitas e Despesas',
    icon: 'wallet',
    permission: 'invoice.record.read',
    available: false,
    group: 'financeiro',
  },
  {
    href: '/app/indicadores',
    label: 'Indicadores',
    icon: 'chart',
    permission: 'kpi.record.read',
    available: false,
    group: 'financeiro',
  },
  {
    href: '/app/notificacoes',
    label: 'Notificações',
    icon: 'bell',
    permission: 'notification.record.read',
    available: false,
    group: 'sistema',
  },
  {
    href: '/app/assistente',
    label: 'Assistente IA',
    icon: 'sparkle',
    permission: 'assistant.record.use',
    available: false,
    group: 'sistema',
  },
  {
    href: '/app/configuracoes',
    label: 'Configurações',
    icon: 'cog',
    permission: 'settings.record.read',
    available: false,
    group: 'sistema',
  },
  {
    href: '/app/auditoria',
    label: 'Auditoria',
    icon: 'shield',
    permission: 'audit.record.read',
    available: false,
    group: 'sistema',
  },
];

export const PORTAL_NAV: readonly NavItem[] = [
  {
    href: '/portal',
    label: 'Painel',
    icon: 'grid',
    permission: 'demand.record.read',
    available: true,
    group: 'operacao',
  },
  {
    href: '/portal/solicitacoes',
    label: 'Minhas solicitações',
    icon: 'inbox',
    permission: 'demand.record.read',
    available: true,
    group: 'operacao',
  },
  {
    href: '/portal/arquivos',
    label: 'Arquivos',
    icon: 'file',
    permission: 'file.record.read',
    available: false,
    group: 'operacao',
  },
  {
    href: '/portal/contratos',
    label: 'Contratos',
    icon: 'doc',
    permission: 'contract.record.read',
    available: false,
    group: 'gestao',
  },
  {
    href: '/portal/notificacoes',
    label: 'Notificações',
    icon: 'bell',
    permission: 'notification.record.read',
    available: false,
    group: 'sistema',
  },
];

/**
 * Rota inicial de cada perfil, após o login.
 *
 * `owner` e `admin` entram no app interno; `editor` também (mas a navegação
 * já esconde o que ele não pode ver); `client` entra no portal.
 */
export function homeRouteFor(role: 'owner' | 'admin' | 'editor' | 'client'): string {
  return role === 'client' ? '/portal' : '/app';
}

/**
 * Verifica se uma rota pode ser acessada por quem tem estas permissões.
 * Usado pelo middleware (guards grosseiros) e pelos guards de página.
 */
export function routePermissionFor(pathname: string): PermissionKey | null {
  const all = [...INTERNAL_NAV, ...PORTAL_NAV];
  // A rota mais específica vence (ex.: /app/clientes antes de /app).
  const match = all
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];

  return match?.permission ?? null;
}
