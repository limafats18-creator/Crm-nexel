/**
 * Clientes Supabase para o servidor.
 *
 * `@supabase/ssr` com cookies httpOnly: o token de sessão NUNCA fica
 * acessível ao JavaScript do browser. Isso elimina a classe de ataque
 * "XSS → roubo de token".
 *
 * Este módulo é `server-only` por construção — importá-lo num Client
 * Component é erro de build.
 */

import 'server-only';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { cache } from 'react';
import type { Database } from './database.types';
import { SESSION_COOKIE_OPTIONS } from './cookie-options';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(
      `Variável de ambiente "${name}" não configurada. ` +
        'Copie .env.example para .env.local e preencha.',
    );
  }
  return value;
}

/**
 * Opções de cookie da sessão.
 *
 * Definidas em `./cookie-options` para que o middleware (runtime Edge)
 * possa usá-las sem arrastar `next/headers`.
 */
export { SESSION_COOKIE_OPTIONS } from './cookie-options';

/**
 * Cliente Supabase ligado à sessão do usuário via cookies.
 *
 * O `getUser()` (não `getSession()`) é que valida contra o servidor de auth —
 * `getSession()` apenas decodifica o JWT localmente.
 */
export const createServerSupabaseClient = cache(async () => {
  const cookieStore = await cookies();

  return createServerClient<Database>(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    {
      cookieOptions: SESSION_COOKIE_OPTIONS,
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Server Components não podem escrever cookies.
            // O middleware faz a refreshed session — este catch é seguro
            // porque o cookie já existe no request.
          }
        },
      },
    },
  );
});
