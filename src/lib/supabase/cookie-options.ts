/**
 * Opções de cookie da sessão.
 *
 * Módulo separado de propósito: o middleware roda no runtime Edge e não
 * pode importar `next/headers`. Este arquivo não tem dependência de
 * runtime, então serve ao app, ao middleware e ao callback.
 *
 * `httpOnly: true` é explícito porque o PADRÃO do `@supabase/ssr` é
 * `httpOnly: false` — o token de sessão ficaria legível pelo JavaScript do
 * browser, o que abre a porta para roubo por XSS. Aqui o cookie é
 * httpOnly: o navegador envia, o JavaScript não lê.
 *
 * `sameSite: 'lax'` e `secure` em produção fecham o restante.
 */
export const SESSION_COOKIE_OPTIONS = {
  path: '/',
  sameSite: 'lax' as const,
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
};
