import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { getSession } from '@/lib/auth/session';
import { homeRouteFor } from '@/lib/navigation';
import type { Database } from '@/lib/supabase/database.types';
import { SESSION_COOKIE_OPTIONS } from '@/lib/supabase/cookie-options';

/**
 * Callback de autenticação (magic link / OAuth).
 *
 * Troca o `code` por uma sessão e grava o cookie httpOnly. O destino final
 * é decidido pelo PAPEL lido no banco — nunca por um parâmetro da URL,
 * que o usuário poderia forjar.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = searchParams.get('next');

  if (!code) {
    return NextResponse.redirect(new URL('/login?erro=link-invalido', origin));
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.redirect(new URL('/login?erro=servico-indisponivel', origin));
  }

  const supabase = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          request.cookies.set(name, value);
        }
      },
    },
  });

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(new URL('/login?erro=link-invalido', origin));
  }

  const session = await getSession();
  if (!session) {
    // Token válido, mas sem perfil provisionado em `app_users`.
    return NextResponse.redirect(new URL('/login?erro=conta-nao-habilitada', origin));
  }

  const target = next && next.startsWith('/') ? next : homeRouteFor(session.user.role);
  return NextResponse.redirect(new URL(target, origin));
}
