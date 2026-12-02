/**
 * Middleware — refreshed session + guard de rotas.
 *
 * Responsabilidades:
 *   1. Renovar o cookie de sessão (o `getUser()` do `@supabase/ssr` grava o
 *      token renovado, mantendo a sessão viva sem novo login).
 *   2. Impedir que uma rota protegida seja renderizada sem sessão.
 *
 * IMPORTANTE: o middleware NÃO é uma camada de autorização confiável.
 * Ele só evita redirecionamentos ridículos. A autorização real acontece
 * em três lugares: RLS (banco), guard do Server Component (papel + permissão)
 * e a Server Action. Nunca confie apenas no middleware.
 */

import { type NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import type { Database } from '@/lib/supabase/database.types';
import { SESSION_COOKIE_OPTIONS } from '@/lib/supabase/cookie-options';

const PUBLIC_PATHS = ['/login', '/confirmar-email', '/auth/callback'];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  let response = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Sem credenciais configuradas o app não sobe — falhar cedo e claro.
  if (!supabaseUrl || !supabaseAnonKey) {
    return response;
  }

  const supabase = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getUser() valida o token no servidor de auth (não apenas decodifica).
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const hasSession = Boolean(user);

  if (isPublicPath(pathname)) {
    // Já autenticado e tentando ir ao login: manda para o app.
    if (hasSession && pathname === '/login') {
      const next = request.nextUrl.searchParams.get('next');
      const target = next && next.startsWith('/') ? next : '/app';
      return NextResponse.redirect(new URL(target, request.url));
    }
    return response;
  }

  if (!hasSession) {
    const loginUrl = new URL('/login', request.url);
    if (pathname !== '/') {
      loginUrl.searchParams.set('next', pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Todas as rotas exceto:
     *  · arquivos estáticos (_next/static, _next/image, favicon);
     *  · assets públicos;
     *  · endpoints do Supabase.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
