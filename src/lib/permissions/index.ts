/**
 * Verificação de permissão na camada de aplicação (camada 2).
 *
 * O banco já filtra tudo via RLS. Isto aqui serve para:
 *   · decidir o que renderizar (camada 3);
 *   · dar uma mensagem de erro clara antes de bater no banco;
 *   · permitir testes unitários da matriz sem subir banco.
 *
 * REGRA: esta função NUNCA substitui a RLS. Ela é uma camada a mais, não
 * a única.
 */

import 'server-only';

import { cache } from 'react';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import {
  PERMISSION_SET,
  ROLE_PERMISSIONS,
  type PermissionKey,
  type Role,
} from './catalog';

export type { PermissionKey, Role };

/** Verifica se a chave existe no catálogo. */
export function isKnownPermission(key: string): key is PermissionKey {
  return PERMISSION_SET.has(key);
}

/**
 * Carrega o conjunto de permissões do usuário.
 *
 * Consulta `role_permissions` do papel do usuário + os overrides individuais
 * (ADR-005). Um override tem precedência absoluta sobre o papel.
 */
export const getUserPermissions = cache(async (userId: string): Promise<Set<PermissionKey>> => {
  const supabase = await createServerSupabaseClient();
  const granted = new Set<PermissionKey>();

  const { data: profile } = await supabase
    .from('app_users')
    .select('role')
    .eq('id', userId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!profile) return granted;

  const { data: roleGrants } = await supabase
    .from('role_permissions')
    .select('permission_key')
    .eq('role', profile.role)
    .eq('allowed', true);

  for (const row of roleGrants ?? []) {
    granted.add(row.permission_key as PermissionKey);
  }

  // Overrides individuais (precedência absoluta).
  const { data: overrides } = await supabase
    .from('user_permission_overrides')
    .select('permission_key, allowed')
    .eq('user_id', userId);

  for (const override of overrides ?? []) {
    if (override.allowed) {
      granted.add(override.permission_key as PermissionKey);
    } else {
      granted.delete(override.permission_key as PermissionKey);
    }
  }

  return granted;
});

/** Verifica uma permissão específica. */
export async function can(
  userId: string,
  permission: PermissionKey,
): Promise<boolean> {
  if (!isKnownPermission(permission)) {
    // Chave desconhecida = negada por padrão. Nunca "fail open".
    return false;
  }
  const permissions = await getUserPermissions(userId);
  return permissions.has(permission);
}

/**
 * Verifica uma permissão no contexto de um recurso.
 *
 * A autorização por recurso (ex.: "esta demanda é visível para mim?") é
 * feita pela RLS no banco — aqui, o recurso entra apenas para decidir se a
 * operação é permitida pelo papel. A RLS fecha a porta final.
 */
export async function assertCan(
  userId: string,
  permission: PermissionKey,
  resource?: { type: string; id: string },
): Promise<void> {
  const allowed = await can(userId, permission);
  if (!allowed) {
    throw new Error(
      `Acesso negado: permissão "${permission}" negada` +
        (resource ? ` para ${resource.type}:${resource.id}` : ''),
    );
  }
}

/**
 * Verifica uma permissão para o usuário atual.
 * Atalho para uso em Server Actions.
 */
export async function canCurrentUser(permission: PermissionKey): Promise<boolean> {
  const { getSession } = await import('@/lib/auth/session');
  const session = await getSession();
  if (!session) return false;
  return can(session.user.id, permission);
}

/**
 * Papéis com permissão sobre uma chave de recurso, para a UI.
 * Usado pelos menus para decidir o que exibir.
 */
export function roleHasPermission(role: Role, permission: PermissionKey): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
