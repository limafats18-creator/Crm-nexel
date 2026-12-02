-- =============================================================================
-- 20260101000003 — Identidade: organização, usuários, vínculos e permissões
-- =============================================================================
-- Este é o alicerce da autorização (ADR-001, ADR-010).
--
-- Modelagem (ADR-010):
--   organizations = a Nexel (a agência)
--   clients       = empresas que compram o serviço
--   app_users     = contas de login (staff OU contato de empresa cliente)
--   memberships   = vínculo app_user ↔ organização (papel interno)
--                  OU app_user ↔ client (papel 'client')
-- =============================================================================

-- -----------------------------------------------------------------------------
-- organizations
-- -----------------------------------------------------------------------------
CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  timezone text NOT NULL DEFAULT 'America/Sao_Paulo',
  currency text NOT NULL DEFAULT 'BRL',
  logo_file_id uuid,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.organizations IS
  'A agência. Single-tenant (ADR-001): existe uma organização, mas o schema '
  'suporta múltiplas sem refatoração.';

-- -----------------------------------------------------------------------------
-- clients — empresas clientes
-- -----------------------------------------------------------------------------
CREATE TABLE public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  name text NOT NULL,
  legal_name text,
  document_type text,
  document text,
  segment text,
  description text,
  logo_file_id uuid,
  -- "Um login para várias empresas" não no MVP (D-P3/ADR-004): 1 app_user
  -- aponta para 1 client. A coluna já existe para permitir a extensão futura.
  status client_status NOT NULL DEFAULT 'prospect',
  onboarded_at timestamptz,
  contract_start_date date,
  contract_end_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT clients_document_format CHECK (
    document IS NULL OR document ~ '^[0-9.\-]{0,32}$'
  )
);

CREATE INDEX clients_org_idx ON public.clients (organization_id) WHERE deleted_at IS NULL;
-- O operator class do pg_trgm precisa ser qualificado com o schema: a
-- extensão vive em `extensions` tanto no ambiente local quanto no Supabase
-- hospedado, e o search_path da sessão não inclui esse schema.
CREATE INDEX clients_name_trgm_idx
  ON public.clients USING gin (name extensions.gin_trgm_ops);
CREATE UNIQUE INDEX clients_document_unique_idx
  ON public.clients (document)
  WHERE document IS NOT NULL AND deleted_at IS NULL;

COMMENT ON COLUMN public.clients.status IS
  'prospect → onboarding (contrato assinado) → active (onboarding aprovado) '
  '→ churned/inactive. Ver ADR-003 e docs/04-fluxos.md §2.';

-- -----------------------------------------------------------------------------
-- app_users — espelho de auth.users
-- -----------------------------------------------------------------------------
-- id = auth.users.id. O papel NÃO vai no JWT: é lido do banco a cada
-- requisição, para que suspender um usuário ou mudar o papel tenha efeito
-- imediato (sem esperar o token expirar).
CREATE TABLE public.app_users (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  email text NOT NULL,
  full_name text NOT NULL,
  avatar_file_id uuid,
  phone text,
  job_title text,
  role app_role NOT NULL,
  status user_status NOT NULL DEFAULT 'active',
  -- ADR-004: aponta para a membership preferida. Permite a transição para
  -- multiempresa sem migração de dados.
  default_client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT app_users_email_unique UNIQUE (email),
  -- Papel interno não tem client associado; papel 'client' exige.
  CONSTRAINT app_users_client_role_check CHECK (
    (role = 'client') OR (default_client_id IS NULL)
  )
);

CREATE INDEX app_users_org_idx ON public.app_users (organization_id) WHERE deleted_at IS NULL;
CREATE INDEX app_users_role_idx ON public.app_users (role) WHERE deleted_at IS NULL;

COMMENT ON COLUMN public.app_users.default_client_id IS
  'ADR-004: association preferida. Habilita multiempresa futura sem migração.';

-- -----------------------------------------------------------------------------
-- client_contacts — pessoas de uma empresa cliente
-- -----------------------------------------------------------------------------
CREATE TABLE public.client_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  whatsapp text,
  role_title text,
  is_primary boolean NOT NULL DEFAULT false,
  -- Vínculo opcional com uma conta de login do portal.
  app_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  can_submit_demand boolean NOT NULL DEFAULT true,
  can_approve boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX client_contacts_client_idx
  ON public.client_contacts (client_id) WHERE deleted_at IS NULL;
CREATE INDEX client_contacts_user_idx
  ON public.client_contacts (app_user_id) WHERE app_user_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- memberships — vínculo usuário ↔ organização ↔ cliente
-- -----------------------------------------------------------------------------
CREATE TABLE public.memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  role app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Um usuário não pode ter a mesma associação (org, client) duplicada.
  CONSTRAINT memberships_unique UNIQUE (user_id, organization_id, client_id)
);

CREATE INDEX memberships_user_idx ON public.memberships (user_id);
CREATE INDEX memberships_client_idx ON public.memberships (client_id) WHERE client_id IS NOT NULL;

COMMENT ON TABLE public.memberships IS
  'ADR-010: liga app_users a organizations (papel interno) ou a clients '
  '(papel client). Permite multiempresa futura sem mudar schema.';

-- -----------------------------------------------------------------------------
-- permissions / role_permissions — catálogo materializado
-- -----------------------------------------------------------------------------
-- O catálogo canônico vive em src/lib/permissions/catalog.ts.
-- Estas tabelas são a materialização no banco, preenchida pelo seed e
-- verificada pelo script de paridade (CI).
CREATE TABLE public.permissions (
  key text PRIMARY KEY,
  module text NOT NULL,
  resource text NOT NULL,
  action text NOT NULL,
  label text NOT NULL,
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.role_permissions (
  role app_role NOT NULL,
  permission_key text NOT NULL REFERENCES public.permissions(key) ON DELETE CASCADE,
  allowed boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role, permission_key)
);

-- Papéis customizados (ex.: "Gerente Financeiro"). Criados por sócio.
CREATE TABLE public.custom_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  key text NOT NULL,
  name text NOT NULL,
  description text,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT custom_roles_unique UNIQUE (organization_id, key)
);

CREATE TABLE public.custom_role_permissions (
  custom_role_id uuid NOT NULL REFERENCES public.custom_roles(id) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES public.permissions(key) ON DELETE CASCADE,
  allowed boolean NOT NULL DEFAULT true,
  PRIMARY KEY (custom_role_id, permission_key)
);

-- ADR-005: concessão individual de permissão, feita exclusivamente por sócio.
-- Existe no schema desde a Fase 0; a tela de concessão entra em fase posterior.
CREATE TABLE public.user_permission_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES public.permissions(key) ON DELETE CASCADE,
  allowed boolean NOT NULL,
  granted_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  reason text,
  CONSTRAINT user_permission_overrides_unique UNIQUE (user_id, permission_key)
);

COMMENT ON TABLE public.user_permission_overrides IS
  'ADR-005: somente um sócio pode conceder. Registrado em audit_log.';

-- -----------------------------------------------------------------------------
-- audit_log — trilha append-only
-- -----------------------------------------------------------------------------
CREATE TABLE public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  before_state jsonb,
  after_state jsonb,
  ip inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_log_org_created_idx ON public.audit_log (organization_id, created_at DESC);
CREATE INDEX audit_log_entity_idx ON public.audit_log (entity_type, entity_id, created_at DESC);
CREATE INDEX audit_log_actor_idx ON public.audit_log (actor_user_id, created_at DESC);

-- Append-only: só o service_role altera. Os demais não podem nem tentar.
REVOKE UPDATE, DELETE ON public.audit_log FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- settings — configurações da organização
-- -----------------------------------------------------------------------------
CREATE TABLE public.settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  key text NOT NULL,
  value jsonb NOT NULL,
  description text,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT settings_unique UNIQUE (organization_id, key)
);

-- -----------------------------------------------------------------------------
-- Triggers de updated_at
-- -----------------------------------------------------------------------------
CREATE TRIGGER organizations_set_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER clients_set_updated_at
  BEFORE UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER app_users_set_updated_at
  BEFORE UPDATE ON public.app_users
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER client_contacts_set_updated_at
  BEFORE UPDATE ON public.client_contacts
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER custom_roles_set_updated_at
  BEFORE UPDATE ON public.custom_roles
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER settings_set_updated_at
  BEFORE UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

