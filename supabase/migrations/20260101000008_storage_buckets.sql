-- =============================================================================
-- 20260101000008 — Buckets, arquivos e policies de Storage
-- =============================================================================
-- Estrutura de path (docs/05 §4.2):
--   {client_id}/{entidade}/{pasta}/{uuid}.{ext}
--
-- O `client_id` como primeiro segmento permite isolamento por path, sem JOIN.
-- O nome original do cliente NUNCA vira path — o nome é sempre um UUID
-- gerado no servidor.
--
-- As policies usam `split_part(name, '/', 1)` para extrair o client_id.
--
-- ORDEM IMPORTA: as tabelas `files` e `file_links` são criadas ANTES das
-- policies de `storage.objects`, porque a policy do editor consulta
-- `file_links` para determinar o escopo.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Buckets
-- -----------------------------------------------------------------------------
-- Todos privados, exceto avatares e logos (leitura pública por URL).
-- As policies de `storage.objects` abaixo é que implementam o isolamento.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES
  ('avatars',            'avatars',            true,   5242880),
  ('client-logos',       'client-logos',       true,   10485760),
  ('branding',           'branding',           false,  52428800),
  ('onboarding',         'onboarding',         false,  209715200),
  ('demand-files',       'demand-files',       false,  524288000),
  ('production',         'production',         false,  5368709120),
  ('deliverables',       'deliverables',       false,  5368709120),
  ('contracts',          'contracts',          false,  52428800),
  ('financial',          'financial',          false,  104857600),
  ('reference-library',  'reference-library',  false,  209715200)
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Helper: extrai o client_id do path do objeto
-- -----------------------------------------------------------------------------
-- O primeiro segmento do path. Retorna NULL quando não é um UUID válido
-- (ex.: objetos internos, como 'internal/branding/...').
CREATE OR REPLACE FUNCTION private.storage_object_client_id(object_name text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_segment text;
BEGIN
  v_segment := split_part(object_name, '/', 1);
  IF v_segment ~ '^[0-9a-fA-F-]{36}$' THEN
    RETURN v_segment::uuid;
  END IF;
  RETURN NULL;
END;
$$;

COMMENT ON FUNCTION private.storage_object_client_id(text) IS
  'Extrai o client_id do primeiro segmento do path do objeto. NULL para '
  'objetos internos (path sem client_id).';

REVOKE ALL ON FUNCTION private.storage_object_client_id(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.storage_object_client_id(text) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Tabela de metadados de arquivos no schema public
-- -----------------------------------------------------------------------------
-- `files` guarda os metadados; o binário vive no Storage. O `storage_path`
-- é o caminho real do objeto, usado pelas policies de storage.objects.
CREATE TABLE public.files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  bucket text NOT NULL,
  path text NOT NULL UNIQUE,
  storage_path text NOT NULL,
  name text NOT NULL,
  mime_type text,
  size_bytes bigint,
  kind text,
  visibility file_visibility NOT NULL DEFAULT 'internal',
  owner_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  uploaded_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT files_size_check CHECK (size_bytes IS NULL OR size_bytes >= 0)
);

CREATE INDEX files_client_idx ON public.files (client_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX files_bucket_kind_idx ON public.files (bucket, kind, created_at DESC) WHERE deleted_at IS NULL;

-- `file_links`: vínculo polimórfico entre arquivo e entidade.
CREATE TABLE public.file_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id uuid NOT NULL REFERENCES public.files(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  storage_path text NOT NULL,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT file_links_unique UNIQUE (file_id, entity_type, entity_id)
);

CREATE INDEX file_links_entity_idx ON public.file_links (entity_type, entity_id);
CREATE INDEX file_links_storage_path_idx ON public.file_links (storage_path);

CREATE TRIGGER files_set_updated_at
  BEFORE UPDATE ON public.files
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Policies de storage.objects
-- -----------------------------------------------------------------------------
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

-- SELECT — cliente: apenas objetos da própria empresa, em buckets liberados.
CREATE POLICY storage_objects_client_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    private.current_role() = 'client'
    AND bucket_id IN ('demand-files', 'deliverables', 'onboarding', 'contracts')
    AND private.storage_object_client_id(name) = private.current_client_id()
  );

-- SELECT — interno:
--   · owner/admin: tudo, exceto o bucket financeiro (que exige permissão
--     financeira explícita);
--   · editor: apenas objetos vinculados a demandas que ele pode ver.
CREATE POLICY storage_objects_internal_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    (
      private.current_role() IN ('owner', 'admin')
      AND (
        bucket_id <> 'financial'
        OR private.has_permission('expense.record.financial')
      )
    )
    OR (
      private.current_role() = 'editor'
      AND bucket_id IN ('demand-files', 'production', 'deliverables', 'branding')
      AND EXISTS (
        SELECT 1
        FROM public.file_links fl
        JOIN public.demands d
          ON d.id = fl.entity_id AND fl.entity_type = 'demand'
        WHERE fl.storage_path = storage.objects.name
          AND private.can_see_demand(d.id)
      )
    )
  );

-- INSERT — cliente: apenas nos buckets de pedido, sempre na PRÓPRIA empresa.
CREATE POLICY storage_objects_client_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    private.current_role() = 'client'
    AND bucket_id IN ('demand-files', 'onboarding')
    AND private.storage_object_client_id(name) = private.current_client_id()
  );

-- INSERT — interno: buckets operacionais, sempre com client_id no path.
CREATE POLICY storage_objects_internal_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_internal()
    AND bucket_id IN ('demand-files', 'production', 'deliverables', 'branding', 'onboarding')
    AND (
      private.storage_object_client_id(name) IS NOT NULL
      OR bucket_id = 'branding'
    )
  );

-- UPDATE — interno apenas; nada é movido entre empresas.
CREATE POLICY storage_objects_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    private.is_internal()
    AND (
      bucket_id <> 'financial'
      OR private.has_permission('expense.record.financial')
    )
  )
  WITH CHECK (
    private.is_internal()
    AND (
      bucket_id <> 'financial'
      OR private.has_permission('expense.record.financial')
    )
  );

-- DELETE — interno; o bucket financeiro exige permissão financeira.
CREATE POLICY storage_objects_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    private.is_internal()
    AND (
      bucket_id <> 'financial'
      OR private.has_permission('expense.record.financial')
    )
  );

-- -----------------------------------------------------------------------------
-- Buckets públicos (avatars, client-logos): leitura por anon
-- -----------------------------------------------------------------------------
CREATE POLICY storage_objects_public_read ON storage.objects
  FOR SELECT TO anon
  USING (bucket_id IN ('avatars', 'client-logos'));

-- -----------------------------------------------------------------------------
-- Policies de files / file_links
-- -----------------------------------------------------------------------------
ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.files FORCE ROW LEVEL SECURITY;

CREATE POLICY files_select ON public.files
  FOR SELECT TO authenticated
  USING (
    (
      private.is_internal()
      AND private.has_permission('file.record.read')
    )
    OR (
      client_id = private.current_client_id()
      AND private.has_permission('file.record.read')
    )
  );

CREATE POLICY files_insert ON public.files
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('file.record.create')
    AND (private.is_internal() OR client_id = private.current_client_id())
  );

CREATE POLICY files_update ON public.files
  FOR UPDATE TO authenticated
  USING (
    private.has_permission('file.record.update')
    AND (private.is_internal() OR client_id = private.current_client_id())
  )
  WITH CHECK (
    private.has_permission('file.record.update')
    AND (private.is_internal() OR client_id = private.current_client_id())
  );

CREATE POLICY files_delete ON public.files
  FOR DELETE TO authenticated
  USING (
    private.has_permission('file.record.delete')
    AND (private.is_internal() OR client_id = private.current_client_id())
  );

ALTER TABLE public.file_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_links FORCE ROW LEVEL SECURITY;

CREATE POLICY file_links_select ON public.file_links
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.files f
      WHERE f.id = file_links.file_id
        AND (
          (private.is_internal() AND private.has_permission('file.link.read'))
          OR (f.client_id = private.current_client_id() AND private.has_permission('file.link.read'))
        )
    )
  );

CREATE POLICY file_links_insert ON public.file_links
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('file.link.create')
    AND EXISTS (
      SELECT 1 FROM public.files f
      WHERE f.id = file_links.file_id
        AND (private.is_internal() OR f.client_id = private.current_client_id())
    )
  );

CREATE POLICY file_links_delete ON public.file_links
  FOR DELETE TO authenticated
  USING (private.has_permission('file.link.delete'));

