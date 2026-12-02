/**
 * Cliente Supabase com `service_role` — SOMENTE no servidor.
 *
 * Regras:
 *   · nunca importar num Client Component (`server-only` impede);
 *   · nunca expor a chave no frontend (fica em variável de ambiente);
 *   · usar apenas em jobs, webhooks e operações que exigem bypass de RLS
 *     (criação de usuário, auditoria, rotinas de recorrência).
 *
 * Toda operação feita aqui precisa ser registrada em `audit_log`.
 */

import 'server-only';

import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY ou NEXT_PUBLIC_SUPABASE_URL não configurada. ' +
        'A service_role é exclusiva do servidor.',
    );
  }

  return createClient<Database>(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
