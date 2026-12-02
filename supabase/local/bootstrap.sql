-- ============================================================================
-- NEXEL — bootstrap do ambiente LOCAL (sem Docker)
-- ----------------------------------------------------------------------------
-- Este arquivo NÃO é uma migration. Ele recria no Postgres portátil local os
-- objetos que o Supabase gerenciado já oferece (roles, schema auth, extensões,
-- funções auth.*). As migrations em supabase/migrations/ são idênticas nos
-- dois ambientes.
--
-- Executar: psql -h 127.0.0.1 -p 5433 -U postgres -d nexel -f supabase/local/bootstrap.sql
-- ============================================================================

-- Schema de extensões (paridade com Supabase) — criado ANTES das extensões,
-- pois `WITH SCHEMA extensions` exige que o schema já exista.
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO public;

-- Extensões que o Supabase já traz por padrão
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA extensions;
-- NOTA: pgTAP não é distribuído nos binários PostgreSQL para Windows (EDB).
-- Por isso os testes de isolamento de RLS são escritos em Vitest, executando
-- contra este Postgres real via `pg` — ver tests/rls/. No CI com Docker,
-- `supabase test db` continua disponível para quem preferir pgTAP.

-- Roles do Supabase: PostgREST conecta como `anon` ou `authenticated`,
-- a aplicação server-side conecta como `service_role`.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
END
$$;

GRANT anon, authenticated, service_role TO postgres;

-- Schema auth (paridade com Supabase Auth)
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

-- Tabela de usuários do auth (espelho local; em produção é o auth.users real)
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid,
  aud varchar(255),
  role varchar(255),
  email varchar(255),
  encrypted_password varchar(255),
  email_confirmed_at timestamptz,
  invited_at timestamptz,
  confirmation_token varchar(255),
  confirmation_sent_at timestamptz,
  recovery_token varchar(255),
  recovery_sent_at timestamptz,
  email_change_token varchar(255),
  email_change_sent_at timestamptz,
  last_sign_in_at timestamptz,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  is_super_admin boolean,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT users_email_key UNIQUE (email)
);

-- Funções do schema auth (idênticas às do Supabase)
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.sub', true), ''),
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

CREATE OR REPLACE FUNCTION auth.role() RETURNS text
LANGUAGE sql STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )
$$;

CREATE OR REPLACE FUNCTION auth.email() RETURNS text
LANGUAGE sql STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.email', true), ''),
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email')
  )
$$;

GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.email() TO anon, authenticated, service_role;

-- Schema de Storage (paridade mínima com Supabase Storage).
-- O storage-api (escrito em Rust) é compilado e rodado localmente; estas
-- tabelas são as que ele espera encontrar.
CREATE SCHEMA IF NOT EXISTS storage;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  owner uuid,
  public boolean DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text REFERENCES storage.buckets(id),
  name text NOT NULL,
  owner uuid,
  metadata jsonb,
  user_metadata jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  path_tokens text[] DEFAULT '{}',
  version text,
  bucket_id_owner uuid
);

CREATE TABLE IF NOT EXISTS storage.objects_acl (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text REFERENCES storage.buckets(id),
  name text NOT NULL,
  owner uuid,
  role_name text,
  granted_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS storage.migrations (
  version text PRIMARY KEY,
  inserted_at timestamptz DEFAULT now()
);

INSERT INTO storage.migrations (version) VALUES ('0.0.1'), ('0.0.2'), ('0.0.3-pgvector')
ON CONFLICT DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA storage TO anon, authenticated, service_role;
GRANT ALL ON SCHEMA storage TO service_role;

-- Extensões expostas no schema `extensions` (Supabase faz o mesmo)
ALTER EXTENSION pgcrypto SET SCHEMA extensions;
ALTER EXTENSION pg_trgm SET SCHEMA extensions;
ALTER EXTENSION "uuid-ossp" SET SCHEMA extensions;
ALTER EXTENSION citext SET SCHEMA extensions;

DO $$
BEGIN
  RAISE NOTICE 'Bootstrap local do NEXEL concluido.';
END
$$;
