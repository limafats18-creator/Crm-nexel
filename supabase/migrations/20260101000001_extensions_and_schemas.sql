-- =============================================================================
-- 20260101000001 — Extensões, schemas e convenções base
-- =============================================================================
-- Objetivo: preparar o schema do banco para as demais migrations.
-- Schema `private`: funções privilegiadas (SECURITY DEFINER) usadas pelas
-- policies de RLS. Nunca é exposto via PostgREST.
-- =============================================================================

-- Extensões. No Supabase já existem; `IF NOT EXISTS` torna a migration
-- idempotente e aplicável tanto no ambiente local quanto no hospedado.
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- Schema privado: fora do schema `public`, logo PostgREST não o expõe.
CREATE SCHEMA IF NOT EXISTS private;

REVOKE ALL ON SCHEMA private FROM public;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- Função genérica de atualização de `updated_at`.
-- SECURITY INVOKER: não precisa de privilégio especial.
CREATE OR REPLACE FUNCTION private.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION private.set_updated_at() IS
  'Trigger genérica: mantém updated_at coerente. Usar em tabelas com a coluna.';

-- Helper de UUID. pgcrypto já é a fonte; gen_random_uuid() é o padrão.
COMMENT ON SCHEMA private IS
  'Funções privilegiadas internas. NUNCA Granted a anon. Sempre com search_path fixo.';

