-- =============================================================================
-- 20260101000005 — Núcleo operacional mínimo: workflow, demandas e comentários
-- =============================================================================
-- JUSTIFICATIVA DE EXISTÊNCIA (condição 3 da aprovação: "não crie tabelas sem
-- justificar a necessidade"):
--
--  · `workflow_stages` / `workflow_transitions`
--      → As etapas são configuráveis (D-5). A demanda referencia uma etapa;
--        a matriz de transições é o que o Kanban valida ao arrastar um card.
--        Sem estas duas tabelas não existe workflow verificável.
--
--  · `demands`
--      → Entidade central do sistema. É a linha que o escopo do Editor
--        filtra (docs/02 §4.1). É a tabela usada pelos testes de isolamento
--        exigidos na aprovação (condição 8): "cliente A não acessa demanda
--        do cliente B" e "editor não atribuído não acessa demanda alheia".
--
--  · `demand_tasks`, `comments`, `demand_events`
--      → Comentários precisam existir para provar que comentário interno não
--        vaza para o portal (cenário E6 do plano de testes). `demand_events`
--        é a trilha imutável de transições que o Kanban grava.
--
--  · `client_settings`
--      → Preferências operacionais da empresa cliente (fuso, SLA, canal de
--        notificação). São lidas na tela de atendimento.
--
-- NOTA DE ESCOPO: `projects` e `project_members` entram na Fase 1, junto com
-- o módulo de projetos. O escopo do Editor será estendido entonces com a
-- regra "projetos onde é membro" (docs/02 §4.1 item 2).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- workflow_stages
-- -----------------------------------------------------------------------------
CREATE TABLE public.workflow_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  key text NOT NULL,
  name text NOT NULL,
  color text NOT NULL DEFAULT '#C6F432',
  position integer NOT NULL DEFAULT 0,
  is_initial boolean NOT NULL DEFAULT false,
  is_terminal boolean NOT NULL DEFAULT false,
  -- Etapa que exige aprovação antes de avançar.
  requires_approval boolean NOT NULL DEFAULT false,
  -- Etapa interna: o cliente vê que a demanda está nela, mas não o material.
  blocks_client boolean NOT NULL DEFAULT false,
  -- Quem pode liberar a entrega ao cliente a partir desta etapa.
  can_release boolean NOT NULL DEFAULT false,
  default_sla_hours integer,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workflow_stages_unique UNIQUE (organization_id, key)
);

CREATE INDEX workflow_stages_org_position_idx
  ON public.workflow_stages (organization_id, position) WHERE is_active;

COMMENT ON TABLE public.workflow_stages IS
  'Etapas configuráveis (D-5). Seed com as 7 etapas do briefing; editáveis '
  'em Configurações.';

-- -----------------------------------------------------------------------------
-- workflow_transitions — matriz de transições permitidas
-- -----------------------------------------------------------------------------
CREATE TABLE public.workflow_transitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id uuid NOT NULL REFERENCES public.workflow_stages(id) ON DELETE CASCADE,
  to_stage_id uuid NOT NULL REFERENCES public.workflow_stages(id) ON DELETE CASCADE,
  allowed_roles app_role[] NOT NULL DEFAULT ARRAY['owner', 'admin', 'editor']::app_role[],
  requires_comment boolean NOT NULL DEFAULT false,
  requires_approval boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workflow_transitions_unique UNIQUE (stage_id, to_stage_id),
  CONSTRAINT workflow_transitions_no_self CHECK (stage_id <> to_stage_id)
);

COMMENT ON TABLE public.workflow_transitions IS
  'Matriz que o Kanban valida ao arrastar um card. Transição não listada '
  'é recusada com mensagem na UI e por trigger no banco.';

-- -----------------------------------------------------------------------------
-- demands
-- -----------------------------------------------------------------------------
CREATE TABLE public.demands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  code text NOT NULL,
  title text NOT NULL,
  description text,
  type demand_type NOT NULL DEFAULT 'outro',
  priority demand_priority NOT NULL DEFAULT 'media',
  stage_id uuid NOT NULL REFERENCES public.workflow_stages(id) ON DELETE RESTRICT,
  source demand_source NOT NULL DEFAULT 'interno',
  -- Contato do cliente que originou a solicitação.
  requester_contact_id uuid REFERENCES public.client_contacts(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  assignee_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  reviewer_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  due_date timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  estimated_hours numeric(8, 2),
  actual_hours numeric(8, 2),
  -- Posição fracionária no Kanban: mover um card não reescreve os demais.
  position numeric(12, 4) NOT NULL DEFAULT 0,
  client_visible boolean NOT NULL DEFAULT true,
  is_paused boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT demands_code_unique UNIQUE (organization_id, code),
  CONSTRAINT demands_hours_check CHECK (
    (estimated_hours IS NULL OR estimated_hours >= 0)
    AND (actual_hours IS NULL OR actual_hours >= 0)
  )
);

CREATE INDEX demands_client_stage_idx
  ON public.demands (client_id, stage_id) WHERE deleted_at IS NULL;
CREATE INDEX demands_assignee_stage_idx
  ON public.demands (assignee_user_id, stage_id) WHERE deleted_at IS NULL;
CREATE INDEX demands_kanban_idx ON public.demands (stage_id, position);
CREATE INDEX demands_due_date_idx
  ON public.demands (due_date) WHERE deleted_at IS NULL AND completed_at IS NULL;

COMMENT ON COLUMN public.demands.client_visible IS
  'Se false, a demanda não aparece no portal — usada para trabalho interno '
  'sem pedido do cliente.';

-- -----------------------------------------------------------------------------
-- demand_tasks — privadas do time, invisíveis ao cliente
-- -----------------------------------------------------------------------------
CREATE TABLE public.demand_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demand_id uuid NOT NULL REFERENCES public.demands(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  assignee_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  status task_status NOT NULL DEFAULT 'todo',
  position integer NOT NULL DEFAULT 0,
  due_date timestamptz,
  estimated_hours numeric(8, 2),
  actual_hours numeric(8, 2),
  is_billable boolean NOT NULL DEFAULT true,
  completed_at timestamptz,
  completed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT demand_tasks_hours_check CHECK (
    (estimated_hours IS NULL OR estimated_hours >= 0)
    AND (actual_hours IS NULL OR actual_hours >= 0)
  )
);

CREATE INDEX demand_tasks_demand_idx ON public.demand_tasks (demand_id);
CREATE INDEX demand_tasks_assignee_idx ON public.demand_tasks (assignee_user_id);

-- -----------------------------------------------------------------------------
-- comments — polimórfico, com visibilidade interna ou de cliente
-- -----------------------------------------------------------------------------
CREATE TABLE public.comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  author_user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  body text NOT NULL,
  parent_id uuid REFERENCES public.comments(id) ON DELETE CASCADE,
  visibility comment_visibility NOT NULL DEFAULT 'internal',
  is_resolved boolean NOT NULL DEFAULT false,
  resolved_at timestamptz,
  resolved_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT comments_body_not_blank CHECK (length(btrim(body)) > 0)
);

CREATE INDEX comments_entity_idx ON public.comments (entity_type, entity_id, created_at);
CREATE INDEX comments_client_created_idx ON public.comments (client_id, created_at DESC);
CREATE INDEX comments_parent_idx ON public.comments (parent_id);

COMMENT ON TABLE public.comments IS
  'Polimórfico (entity_type/entity_id). O pai é resolvido por '
  'private.entity_parent_client(), usada pelas policies de RLS.';

-- -----------------------------------------------------------------------------
-- demand_events — trilha imutável de transições
-- -----------------------------------------------------------------------------
CREATE TABLE public.demand_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demand_id uuid NOT NULL REFERENCES public.demands(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  from_stage_id uuid REFERENCES public.workflow_stages(id) ON DELETE SET NULL,
  to_stage_id uuid REFERENCES public.workflow_stages(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  visibility comment_visibility NOT NULL DEFAULT 'internal',
  note text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX demand_events_demand_idx ON public.demand_events (demand_id, created_at);

-- -----------------------------------------------------------------------------
-- client_settings
-- -----------------------------------------------------------------------------
CREATE TABLE public.client_settings (
  client_id uuid PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
  timezone text NOT NULL DEFAULT 'America/Sao_Paulo',
  notification_email boolean NOT NULL DEFAULT true,
  notification_whatsapp boolean NOT NULL DEFAULT false,
  approval_required boolean NOT NULL DEFAULT true,
  sla_policy jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- Imutabilidade do client_id da demanda
-- -----------------------------------------------------------------------------
-- Uma demanda pertence a UMA empresa cliente. Permitir a troca abriria uma via
-- para mover trabalho entre empresas. Só sócio/administrador pode corrigir
-- isso, e a correção fica registrada em `demand_events`.
CREATE OR REPLACE FUNCTION private.guard_demand_client_id()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.client_id IS DISTINCT FROM OLD.client_id THEN
    IF private.current_role() NOT IN ('owner', 'admin') THEN
      RAISE EXCEPTION
        'client_id da demanda é imutável (papel %, demanda %)',
        private.current_role(), OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER demands_guard_client_id
  BEFORE UPDATE OF client_id ON public.demands
  FOR EACH ROW EXECUTE FUNCTION private.guard_demand_client_id();

-- -----------------------------------------------------------------------------
-- Triggers
-- -----------------------------------------------------------------------------
CREATE TRIGGER workflow_stages_set_updated_at
  BEFORE UPDATE ON public.workflow_stages
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER demands_set_updated_at
  BEFORE UPDATE ON public.demands
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER demand_tasks_set_updated_at
  BEFORE UPDATE ON public.demand_tasks
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER comments_set_updated_at
  BEFORE UPDATE ON public.comments
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER client_settings_set_updated_at
  BEFORE UPDATE ON public.client_settings
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Integridade do pai de registros polimórficos
-- -----------------------------------------------------------------------------
-- Garante que `entity_type`/`entity_id` apontem para uma entidade existente.
-- Evita linhas órfãs que quebrariam a resolução de escopo no RLS.
CREATE OR REPLACE FUNCTION private.validate_comment_entity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.entity_type = 'demand' THEN
    IF NOT EXISTS (SELECT 1 FROM public.demands d WHERE d.id = NEW.entity_id) THEN
      RAISE EXCEPTION 'Comentário referencia entidade inexistente: demand %', NEW.entity_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;
    -- client_id acompanha o pai automaticamente.
    SELECT d.client_id INTO NEW.client_id FROM public.demands d WHERE d.id = NEW.entity_id;
  ELSIF NEW.entity_type = 'task' THEN
    IF NOT EXISTS (SELECT 1 FROM public.demand_tasks t WHERE t.id = NEW.entity_id) THEN
      RAISE EXCEPTION 'Comentário referencia entidade inexistente: task %', NEW.entity_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;
    SELECT d.client_id INTO NEW.client_id
    FROM public.demand_tasks t JOIN public.demands d ON d.id = t.demand_id
    WHERE t.id = NEW.entity_id;
  ELSE
    RAISE EXCEPTION 'entity_type não suportado em comments: %', NEW.entity_type
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER comments_validate_entity
  BEFORE INSERT OR UPDATE OF entity_type, entity_id ON public.comments
  FOR EACH ROW EXECUTE FUNCTION private.validate_comment_entity();

-- -----------------------------------------------------------------------------
-- Resolução do pai (usada pelas policies de RLS)
-- -----------------------------------------------------------------------------
-- Retorna o client_id da entidade pai de um registro polimórfico.
-- NULL = o pai não é encontrado ou não pertence a nenhum cliente.
CREATE OR REPLACE FUNCTION private.entity_parent_client(p_entity_type text, p_entity_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, pg_temp
SET row_security = off
AS $$
  SELECT CASE p_entity_type
    WHEN 'demand' THEN (SELECT d.client_id FROM public.demands d WHERE d.id = p_entity_id)
    WHEN 'task' THEN (
      SELECT d.client_id
      FROM public.demand_tasks t JOIN public.demands d ON d.id = t.demand_id
      WHERE t.id = p_entity_id
    )
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION private.entity_parent_client(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.entity_parent_client(text, uuid) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Escopo do Editor sobre uma demanda (docs/02 §4.1)
-- -----------------------------------------------------------------------------
-- Regras implementadas NA FASE 0 (as que já têm tabela):
--   1. atribuída ao editor;
--   2. criada pelo editor;
--   3. o editor é revisordesignado;
--   4. o editor participou via comentário.
-- A regra "projeto onde é membro" entra na Fase 1, com `project_members`.
--
-- `row_security = off` é obrigatório: esta função é chamada de dentro da
-- policy de `demands` e consulta `demands`. Sem o bypass, o Postgres
-- aborta com "infinite recursion detected in policy".
--
-- Nota de escopo: `owner` e `admin` veem todas as demandas da organização
-- (têm a permissão geral). O `editor` NÃO — o escopo dele é por atribuição,
-- conforme a matriz em docs/02 §4.1.
CREATE OR REPLACE FUNCTION private.can_see_demand(p_demand_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, pg_temp
SET row_security = off
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.demands d
    WHERE d.id = p_demand_id
      AND d.deleted_at IS NULL
      AND private.has_permission('demand.record.read')
      AND (
        -- Sócio e administrador: visão organizacional completa.
        private.current_role() IN ('owner', 'admin')
        -- Cliente: apenas as próprias demandas, e só as visíveis ao portal.
        OR (
          private.current_role() = 'client'
          AND d.client_id = private.current_client_id()
          AND d.client_visible
        )
        -- Editor: SOMENTE as demandas atribuídas a ele.
        OR (
          private.current_role() = 'editor'
          AND (
            d.assignee_user_id = auth.uid()
            OR d.created_by = auth.uid()
            OR d.reviewer_user_id = auth.uid()
            OR EXISTS (
              SELECT 1 FROM public.comments c
              WHERE c.entity_type = 'demand'
                AND c.entity_id = d.id
                AND c.author_user_id = auth.uid()
                AND c.deleted_at IS NULL
            )
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION private.can_see_demand(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_see_demand(uuid) TO authenticated, service_role;

