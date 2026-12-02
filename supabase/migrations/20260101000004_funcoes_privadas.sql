-- =============================================================================
-- 20260101000004 — Funções privilegiadas (schema `private`)
-- =============================================================================
-- São a fonte da verdade da autorização no banco (ADR-001, camada 1).
--
-- REGRAS OBRIGATÓRIAS (checklist de code review):
--  1. `SECURITY DEFINER` só quando necessário (leitura de papel/membership).
--  2. `SET search_path = private, pg_temp` SEMPRE — sem isso, um usuário
--     controla o search_path e hijacka a função (CVE-2018-1058).
--  3. `SET row_security = off` SEMPRE que a função consultar tabela com RLS.
--     Sem isso, a policy chama a função, a função consulta a mesma tabela,
--     a policy roda de novo → "infinite recursion detected in policy".
--     O bypass é seguro porque a função roda como `SECURITY DEFINER` com
--     dono superusuário e devolve apenas decisões de escopo — nunca
--     conteúdo de dados de outra empresa.
--  4. `REVOKE ALL ... FROM public` e grant explícito a `authenticated`.
--  5. Funções que recebem uuid de entidade validam existência e escopo.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Identidade do chamador
-- -----------------------------------------------------------------------------
-- NOTA: o tipo de retorno é qualificado como `public.app_role` porque o
-- `search_path` da função é `private, pg_temp` — sem a qualifying, o
-- PostgreSQL não localiza o enum na hora de criar a função.
CREATE OR REPLACE FUNCTION private.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, pg_temp
SET row_security = off
AS $$
  SELECT auth.uid();
$$;

-- O papel vive no BANCO, não no JWT: suspender um usuário ou trocar o papel
-- tem efeito imediato, sem esperar o token expirar.
CREATE OR REPLACE FUNCTION private.current_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, pg_temp
SET row_security = off
AS $$
  SELECT COALESCE(
    (
      SELECT m.role
      FROM public.memberships m
      WHERE m.user_id = auth.uid()
      ORDER BY
        -- Membership interna tem precedência sobre a de cliente: um
        -- collaborator interno nunca "cai" no papel de cliente.
        (m.client_id IS NULL) DESC,
        m.created_at ASC
      LIMIT 1
    ),
    NULL
  );
$$;

-- O client_id do usuário autenticado (papel 'client').
-- NULL para papéis internos — é assim que o banco distingue
-- "usuário interno" de "usuário de empresa cliente".
CREATE OR REPLACE FUNCTION private.current_client_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, pg_temp
SET row_security = off
AS $$
  SELECT COALESCE(
    (
      SELECT m.client_id
      FROM public.memberships m
      WHERE m.user_id = auth.uid() AND m.client_id IS NOT NULL
      ORDER BY m.created_at ASC
      LIMIT 1
    ),
    (
      -- ADR-004: associação preferida quando a membership é ambígua.
      SELECT au.default_client_id
      FROM public.app_users au
      WHERE au.id = auth.uid() AND au.default_client_id IS NOT NULL
      LIMIT 1
    ),
    NULL
  );
$$;

CREATE OR REPLACE FUNCTION private.is_internal()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT private.current_role() IN ('owner', 'admin', 'editor');
$$;

-- -----------------------------------------------------------------------------
-- Verificação de permissão
-- -----------------------------------------------------------------------------
-- Ordem de resolução:
--   1. Override individual (ADR-005) — precedência absoluta.
--   2. role_permissions do papel.
--
-- Um papel 'admin' NUNCA recebe ação `financial` pelo papel: a permissão
-- financeira do administrador técnico só existe por override explícito de
-- sócio (ADR-005). A trava abaixo garante isso mesmo que o seed mude.
CREATE OR REPLACE FUNCTION private.has_permission(p_permission_key text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, pg_temp
SET row_security = off
AS $$
DECLARE
  v_role public.app_role;
  v_user uuid := auth.uid();
  v_override boolean;
  v_from_role boolean;
BEGIN
    IF v_user IS NULL THEN
      RETURN false;
    END IF;

    -- 1. Override individual tem precedência absoluta.
    --    O parâmetro é prefixado com `p_` porque `permission_key` também é
    --    nome de coluna — sem o prefixo, o SQL fica ambíguo.
    SELECT o.allowed INTO v_override
    FROM public.user_permission_overrides o
    WHERE o.user_id = v_user
      AND o.permission_key = p_permission_key
      AND (o.expires_at IS NULL OR o.expires_at > now())
    LIMIT 1;

    IF FOUND THEN
      RETURN v_override;
    END IF;

    v_role := private.current_role();
    IF v_role IS NULL THEN
      RETURN false;
    END IF;

    SELECT rp.allowed INTO v_from_role
    FROM public.role_permissions rp
    WHERE rp.role = v_role AND rp.permission_key = p_permission_key
    LIMIT 1;

    IF NOT FOUND OR NOT v_from_role THEN
      RETURN false;
    END IF;

    -- 2. Trava do ADR-005: 'admin' nunca recebe 'financial' pelo papel.
    IF v_role = 'admin' AND p_permission_key LIKE '%.financial' THEN
      RETURN false;
    END IF;

    RETURN true;
END;
$$;

COMMENT ON FUNCTION private.has_permission(text) IS
  'ADR-001/ADR-005. Override individual > papel. Admin nunca recebe financial '
  'pelo papel — apenas por override explícito de sócio.';

-- -----------------------------------------------------------------------------
-- Escopo de cliente
-- -----------------------------------------------------------------------------
-- "Usuário de empresa cliente" = tem client_id resolvível.
CREATE OR REPLACE FUNCTION private.has_client_access(target_client_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, pg_temp
SET row_security = off
AS $$
  SELECT
    target_client_id IS NOT NULL
    AND (
      -- Interno: acesso depende da permissão, não do vínculo de cliente.
      (private.is_internal() AND private.has_permission('client.record.read'))
      OR target_client_id = private.current_client_id()
    );
$$;

COMMENT ON FUNCTION private.has_client_access(uuid) IS
  'Usado por policies cujo predicate precisa saber se o alvo pertence a uma '
  'empresa que o chamador pode acessar.';

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION private.current_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.current_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.current_client_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.is_internal() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.has_permission(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.has_client_access(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION private.current_user_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_client_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_internal() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_permission(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_client_access(uuid) TO authenticated, service_role;

-- `anon` não executa nada em `private`. Quem não está autenticado não tem
-- papel e portanto não tem permissão alguma.
GRANT USAGE ON SCHEMA private TO authenticated, service_role;
REVOKE USAGE ON SCHEMA private FROM anon;

-- Funções de trigger: executadas no contexto do usuário que escreve a linha,
-- por isso precisam de EXECUTE para `authenticated`.
GRANT EXECUTE ON FUNCTION private.set_updated_at() TO authenticated, service_role;

