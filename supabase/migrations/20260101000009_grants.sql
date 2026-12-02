-- =============================================================================
-- 20260101000009 — Grants de papel
-- =============================================================================
-- O Supabase gerenciado já concede esses privilégios. No ambiente local
-- (Postgres portátil), eles precisam ser explícitos.
--
-- Princípio:
--   · `anon`          → nada além de leitura nos buckets públicos.
--   · `authenticated` → CRUD nas tabelas de negócio, SUJEITO às policies de RLS.
--   · `service_role`  → bypass de RLS (BYPASSRLS). Usado apenas pelo servidor
--                        (Server Actions, jobs, webhooks). NUNCA no frontend.
--
-- Toda tabela nova precisa aparecer aqui. `ALTER DEFAULT PRIVILEGES` cobre as
-- tabelas criadas depois deste ponto por outros migrations.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Padrão para tabelas futuras
-- -----------------------------------------------------------------------------
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Tabelas existentes
-- -----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Schema private: só `authenticated` (para as policies) e `service_role`.
-- `anon` nunca executa função privilegiada.
-- -----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA private TO authenticated, service_role;
REVOKE USAGE ON SCHEMA private FROM anon;
REVOKE ALL ON SCHEMA private FROM public;

-- -----------------------------------------------------------------------------
-- Schema auth
-- -----------------------------------------------------------------------------
-- O GoTrue (ou o servidor) gerencia as contas. `authenticated` precisa apenas
-- do SELECT no próprio registro para as políticas.
GRANT USAGE ON SCHEMA auth TO authenticated, service_role;
GRANT SELECT ON auth.users TO authenticated, service_role;
GRANT ALL ON auth.users TO service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.email() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Schema storage
-- -----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA storage TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA storage TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA storage TO service_role;

-- -----------------------------------------------------------------------------
-- Regras específicas por tabela
-- -----------------------------------------------------------------------------
-- O log de auditoria é append-only para os usuários: podem ler (quem tem
-- permissão) mas nunca escrever, alterar ou apagar. A escrita vem do servidor.
REVOKE INSERT, UPDATE, DELETE ON public.audit_log FROM authenticated;
GRANT SELECT ON public.audit_log TO authenticated;
GRANT ALL ON public.audit_log TO service_role;

-- O catálogo de permissões é leitura para qualquer autenticado.
GRANT SELECT ON public.permissions, public.role_permissions TO authenticated;

-- O bucket financeiro exige permissão financeira; o SELECT genérico acima é
-- neutralizado pela policy de storage.objects, que exige
-- `expense.financial` para o bucket 'financial'.

