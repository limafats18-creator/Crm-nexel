'use server';

/**
 * Server Actions de autenticação.
 *
 * Toda Server Action é uma superfície pública na web: quem a chama não é
 * necessariamente o usuário da sessão. Por isso TODAS elas:
 *   · validam a entrada com Zod;
 *   · verificam a sessão no servidor;
 *   · devolvem um resultado tipado, nunca lançam vazamento de stack trace.
 */

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getSession } from '@/lib/auth/session';
import { homeRouteFor } from '@/lib/navigation';

export type AuthResult = { ok: true; message: string } | { ok: false; message: string };

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Informe um e-mail válido.')
  .max(254, 'E-mail muito longo.');

const passwordSchema = z
  .string()
  .min(8, 'A senha deve ter ao menos 8 caracteres.')
  .max(200, 'Senha muito longa.');

/**
 * Envia o magic link (link de acesso por e-mail).
 *
 * Não reveals se o e-mail existe na base — a resposta é a mesma nos dois
 * casos, para não permitir enumeração de contas.
 */
export async function requestMagicLink(
  _prev: AuthResult | null,
  formData: FormData,
): Promise<AuthResult> {
  const parsed = emailSchema.safeParse(formData.get('email'));
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'E-mail inválido.' };
  }

  const supabase = await createServerSupabaseClient();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: {
      emailRedirectTo: `${appUrl}/auth/callback`,
      shouldCreateUser: false, // cadastro é feito por um sócio/admin, não pelo formulário.
    },
  });

  if (error) {
    // Mensagem genérica: não confirma se a conta existe.
    return {
      ok: false,
      message: 'Não foi possível enviar o link agora. Tente novamente em instantes.',
    };
  }

  return {
    ok: true,
    message: 'Se o e-mail estiver cadastrado, você receberá um link de acesso em instantes.',
  };
}

/** Autentica com e-mail e senha. */
export async function signInWithPassword(
  _prev: AuthResult | null,
  formData: FormData,
): Promise<AuthResult> {
  const email = emailSchema.safeParse(formData.get('email'));
  const password = passwordSchema.safeParse(formData.get('password'));

  if (!email.success || !password.success) {
    const issues = email.success ? password.error?.issues : email.error?.issues;
    return { ok: false, message: issues?.[0]?.message ?? 'Dados inválidos.' };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: email.data,
    password: password.data,
  });

  if (error) {
    return { ok: false, message: 'E-mail ou senha incorretos.' };
  }

  const session = await getSession();
  if (!session) {
    // Token válido, mas sem perfil em `app_users` — usuário não provisionado.
    return {
      ok: false,
      message: 'Sua conta ainda não foi habilitada. Fale com um sócio da NEXEL.',
    };
  }

  redirect(homeRouteFor(session.user.role));
}

/** Encerra a sessão. */
export async function signOut(): Promise<void> {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut();
  redirect('/login');
}
