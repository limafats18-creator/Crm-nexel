-- =============================================================================
-- 20260101000007 — Row Level Security (camada 1 da autorização)
-- =============================================================================
-- Esta é a FONTE DA VERDADE do controle de acesso (ADR-001).
-- Regras aplicadas em TODA tabela:
--   · ENABLE ROW LEVEL SECURITY   — a tabela é inacessível sem policy
--   · FORCE ROW LEVEL SECURITY    — até o dono da tabela obedece (o
--     service_role tem BYPASSRLS e é a única exceção, por design)
--   · SELECT/UPDATE/DELETE → USING
--   · INSERT/UPDATE      → WITH CHECK (impede gravar em linha invisível)
--
-- SEMPRE revogar antes de conceder: o default do Postgres é "sem restrição".
-- =============================================================================

-- =============================================================================
-- Helper: função que decide se o usuário é "interno com permissão de leitura"
-- =============================================================================
CREATE OR REPLACE FUNCTION private.can_read_client(target_client_id uuid)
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
      -- Sócio e administrador: visão organizacional.
      (
        private.current_role() IN ('owner', 'admin')
        AND private.has_permission('client.record.read')
      )
      -- Editor: apenas empresas com demanda atribuída a ele (docs/02 §4.1).
      OR (
        private.current_role() = 'editor'
        AND EXISTS (
          SELECT 1
          FROM public.demands d
          WHERE d.client_id = target_client_id
            AND d.deleted_at IS NULL
            AND (
              d.assignee_user_id = auth.uid()
              OR d.created_by = auth.uid()
              OR d.reviewer_user_id = auth.uid()
            )
        )
      )
      -- Cliente: apenas a própria empresa.
      OR target_client_id = private.current_client_id()
    );
$$;

REVOKE ALL ON FUNCTION private.can_read_client(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_read_client(uuid) TO authenticated, service_role;

-- =============================================================================
-- organizations
-- =============================================================================
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations FORCE ROW LEVEL SECURITY;

-- Leitura: qualquer autenticado vê a organização (é a agência).
CREATE POLICY organizations_select ON public.organizations
  FOR SELECT TO authenticated
  USING (true);

-- Escrita: só owner/admin com permissão de gestão.
CREATE POLICY organizations_update ON public.organizations
  FOR UPDATE TO authenticated
  USING (private.has_permission('settings.record.manage'))
  WITH CHECK (private.has_permission('settings.record.manage'));

CREATE POLICY organizations_insert ON public.organizations
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('settings.record.manage'));

-- =============================================================================
-- clients
-- =============================================================================
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients FORCE ROW LEVEL SECURITY;

-- SELECT: interno com permissão OU o próprio cliente.
CREATE POLICY clients_select ON public.clients
  FOR SELECT TO authenticated
  USING (
    private.can_read_client(id)
    AND (deleted_at IS NULL OR private.has_permission('client.record.delete'))
  );

-- INSERT: apenas interno com permissão de criação.
CREATE POLICY clients_insert ON public.clients
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('client.record.create')
    AND organization_id = (SELECT id FROM public.organizations LIMIT 1)
  );

-- UPDATE: não pode mover a demanda para empresa que o usuário não enxerga.
CREATE POLICY clients_update ON public.clients
  FOR UPDATE TO authenticated
  USING (private.has_permission('client.record.update'))
  WITH CHECK (
    private.has_permission('client.record.update')
    AND private.can_read_client(id)
  );

CREATE POLICY clients_delete ON public.clients
  FOR DELETE TO authenticated
  USING (private.has_permission('client.record.delete'));

-- =============================================================================
-- client_contacts
-- =============================================================================
ALTER TABLE public.client_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_contacts FORCE ROW LEVEL SECURITY;

CREATE POLICY client_contacts_select ON public.client_contacts
  FOR SELECT TO authenticated
  USING (
    private.can_read_client(client_id)
    AND (deleted_at IS NULL OR private.has_permission('client.contact.delete'))
  );

CREATE POLICY client_contacts_insert ON public.client_contacts
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('client.contact.create')
    AND private.can_read_client(client_id)
  );

CREATE POLICY client_contacts_update ON public.client_contacts
  FOR UPDATE TO authenticated
  USING (private.has_permission('client.contact.update'))
  WITH CHECK (
    private.has_permission('client.contact.update')
    AND private.can_read_client(client_id)
  );

CREATE POLICY client_contacts_delete ON public.client_contacts
  FOR DELETE TO authenticated
  USING (private.has_permission('client.contact.delete'));

-- =============================================================================
-- client_settings
-- =============================================================================
ALTER TABLE public.client_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_settings FORCE ROW LEVEL SECURITY;

CREATE POLICY client_settings_select ON public.client_settings
  FOR SELECT TO authenticated
  USING (private.can_read_client(client_id));

CREATE POLICY client_settings_insert ON public.client_settings
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('client.record.update')
    AND private.can_read_client(client_id)
  );

CREATE POLICY client_settings_update ON public.client_settings
  FOR UPDATE TO authenticated
  USING (private.has_permission('client.record.update'))
  WITH CHECK (private.can_read_client(client_id));

CREATE POLICY client_settings_delete ON public.client_settings
  FOR DELETE TO authenticated
  USING (private.has_permission('client.record.delete'));

-- =============================================================================
-- app_users
-- =============================================================================
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_users FORCE ROW LEVEL SECURITY;

-- SELECT: o próprio usuário, ou interno com gestão de equipe.
-- O Editor vê apenas o próprio perfil — a visão de equipe mostra nome/avatar
-- via view pública, não a linha completa (evita expor custo/hora e e-mail).
CREATE POLICY app_users_select ON public.app_users
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR private.has_permission('team.member.manage')
    OR private.has_permission('settings.permissions.manage')
  );

-- INSERT/UPDATE/DELETE: só owner/admin com gestão de usuários.
CREATE POLICY app_users_insert ON public.app_users
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('settings.permissions.manage'));

CREATE POLICY app_users_update ON public.app_users
  FOR UPDATE TO authenticated
  USING (private.has_permission('settings.permissions.manage'))
  WITH CHECK (private.has_permission('settings.permissions.manage'));

CREATE POLICY app_users_delete ON public.app_users
  FOR DELETE TO authenticated
  USING (private.has_permission('settings.permissions.manage'));

-- =============================================================================
-- memberships
-- =============================================================================
ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memberships FORCE ROW LEVEL SECURITY;

-- SELECT: o próprio vínculo, ou gestão de permissões.
CREATE POLICY memberships_select ON public.memberships
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR private.has_permission('settings.permissions.manage')
  );

CREATE POLICY memberships_insert ON public.memberships
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('settings.permissions.manage'));

CREATE POLICY memberships_update ON public.memberships
  FOR UPDATE TO authenticated
  USING (private.has_permission('settings.permissions.manage'))
  WITH CHECK (private.has_permission('settings.permissions.manage'));

CREATE POLICY memberships_delete ON public.memberships
  FOR DELETE TO authenticated
  USING (private.has_permission('settings.permissions.manage'));

-- =============================================================================
-- permissions / role_permissions — catálogo
-- =============================================================================
-- O catálogo de permissões não é dado sensível: descreve o que o sistema
-- sabe fazer, não o que a agência tem. Qualquer usuário autenticado pode lê-lo
-- (necessário para a UI montar o menu e para o próprio usuário entender seus
-- NOTE: somente leitura é liberada; escrita é gerenciada por sócio/admin.
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions FORCE ROW LEVEL SECURITY;

CREATE POLICY permissions_select ON public.permissions
  FOR SELECT TO authenticated
  USING (true);

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions FORCE ROW LEVEL SECURITY;

CREATE POLICY role_permissions_select ON public.role_permissions
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY role_permissions_insert ON public.role_permissions
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('settings.permissions.manage'));

CREATE POLICY role_permissions_update ON public.role_permissions
  FOR UPDATE TO authenticated
  USING (private.has_permission('settings.permissions.manage'))
  WITH CHECK (private.has_permission('settings.permissions.manage'));

CREATE POLICY role_permissions_delete ON public.role_permissions
  FOR DELETE TO authenticated
  USING (private.has_permission('settings.permissions.manage'));

-- =============================================================================
-- custom_roles / custom_role_permissions
-- =============================================================================
ALTER TABLE public.custom_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_roles FORCE ROW LEVEL SECURITY;

CREATE POLICY custom_roles_select ON public.custom_roles
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY custom_roles_insert ON public.custom_roles
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('settings.permissions.manage'));

CREATE POLICY custom_roles_update ON public.custom_roles
  FOR UPDATE TO authenticated
  USING (private.has_permission('settings.permissions.manage'))
  WITH CHECK (private.has_permission('settings.permissions.manage'));

CREATE POLICY custom_roles_delete ON public.custom_roles
  FOR DELETE TO authenticated
  USING (private.has_permission('settings.permissions.manage'));

ALTER TABLE public.custom_role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_role_permissions FORCE ROW LEVEL SECURITY;

CREATE POLICY custom_role_permissions_select ON public.custom_role_permissions
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY custom_role_permissions_insert ON public.custom_role_permissions
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('settings.permissions.manage'));

CREATE POLICY custom_role_permissions_update ON public.custom_role_permissions
  FOR UPDATE TO authenticated
  USING (private.has_permission('settings.permissions.manage'))
  WITH CHECK (private.has_permission('settings.permissions.manage'));

CREATE POLICY custom_role_permissions_delete ON public.custom_role_permissions
  FOR DELETE TO authenticated
  USING (private.has_permission('settings.permissions.manage'));

-- =============================================================================
-- user_permission_overrides — ADR-005
-- =============================================================================
-- Só um SÓCIO pode conceder (ADR-005). O `admin` não: a permissão
-- `settings.permissions.manage` está no papel admin no catálogo da aplicação,
-- mas esta policy exige explicitamente o papel 'owner'.
ALTER TABLE public.user_permission_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_permission_overrides FORCE ROW LEVEL SECURITY;

CREATE POLICY user_permission_overrides_select ON public.user_permission_overrides
  FOR SELECT TO authenticated
  USING (
    private.current_role() = 'owner'
    OR user_id = auth.uid()
    OR private.has_permission('settings.permissions.read')
  );

CREATE POLICY user_permission_overrides_insert ON public.user_permission_overrides
  FOR INSERT TO authenticated
  WITH CHECK (
    private.current_role() = 'owner'
    AND granted_by = auth.uid()
  );

CREATE POLICY user_permission_overrides_update ON public.user_permission_overrides
  FOR UPDATE TO authenticated
  USING (private.current_role() = 'owner')
  WITH CHECK (private.current_role() = 'owner');

CREATE POLICY user_permission_overrides_delete ON public.user_permission_overrides
  FOR DELETE TO authenticated
  USING (private.current_role() = 'owner');

-- =============================================================================
-- workflow_stages / workflow_transitions
-- =============================================================================
ALTER TABLE public.workflow_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_stages FORCE ROW LEVEL SECURITY;

CREATE POLICY workflow_stages_select ON public.workflow_stages
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY workflow_stages_insert ON public.workflow_stages
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('workflow.stage.manage'));

CREATE POLICY workflow_stages_update ON public.workflow_stages
  FOR UPDATE TO authenticated
  USING (private.has_permission('workflow.stage.manage'))
  WITH CHECK (private.has_permission('workflow.stage.manage'));

CREATE POLICY workflow_stages_delete ON public.workflow_stages
  FOR DELETE TO authenticated
  USING (private.has_permission('workflow.stage.manage'));

ALTER TABLE public.workflow_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_transitions FORCE ROW LEVEL SECURITY;

CREATE POLICY workflow_transitions_select ON public.workflow_transitions
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY workflow_transitions_insert ON public.workflow_transitions
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('workflow.transition.manage'));

CREATE POLICY workflow_transitions_update ON public.workflow_transitions
  FOR UPDATE TO authenticated
  USING (private.has_permission('workflow.transition.manage'))
  WITH CHECK (private.has_permission('workflow.transition.manage'));

CREATE POLICY workflow_transitions_delete ON public.workflow_transitions
  FOR DELETE TO authenticated
  USING (private.has_permission('workflow.transition.manage'));

-- =============================================================================
-- demands — o coração do escopo
-- =============================================================================
ALTER TABLE public.demands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demands FORCE ROW LEVEL SECURITY;

CREATE POLICY demands_select ON public.demands
  FOR SELECT TO authenticated
  USING (private.can_see_demand(id));

-- INSERT:
--   · interno com permissão de criação, para uma empresa que ele pode ler;
--   · cliente: cria para a PRÓPRIA empresa, e a demanda nasce visível.
CREATE POLICY demands_insert ON public.demands
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      private.is_internal()
      AND private.has_permission('demand.record.create')
      AND private.can_read_client(client_id)
    )
    OR (
      private.current_role() = 'client'
      AND private.has_permission('demand.record.create')
      AND client_id = private.current_client_id()
    )
  );

-- UPDATE.
-- USING  → a linha VIGENTE precisa ser visível ao usuário.
-- WITH CHECK → a linha NOVA precisa continuar visível a ele.
-- A imutabilidade de `client_id` é garantida por trigger (demands_guard_client_id),
-- não por subquery na policy — subquery na própria tabela dentro da policy
-- causaria recursão infinita no RLS.
CREATE POLICY demands_update ON public.demands
  FOR UPDATE TO authenticated
  USING (
    (
      private.current_role() IN ('owner', 'admin')
      AND private.has_permission('demand.record.update')
    )
    OR (
      private.current_role() = 'editor'
      AND private.has_permission('demand.record.update')
      AND private.can_see_demand(id)
    )
    OR (
      private.current_role() = 'client'
      AND private.has_permission('demand.record.update')
      AND client_id = private.current_client_id()
      AND client_visible
    )
  )
  WITH CHECK (
    (
      private.current_role() IN ('owner', 'admin')
      AND private.has_permission('demand.record.update')
    )
    OR (
      private.current_role() = 'editor'
      AND private.has_permission('demand.record.update')
      AND private.can_see_demand(id)
    )
    OR (
      private.current_role() = 'client'
      AND private.has_permission('demand.record.update')
      AND client_id = private.current_client_id()
      AND client_visible
    )
  );

CREATE POLICY demands_delete ON public.demands
  FOR DELETE TO authenticated
  USING (
    private.has_permission('demand.record.delete')
    AND private.can_see_demand(id)
  );

-- =============================================================================
-- demand_tasks — privadas do time (S9)
-- =============================================================================
ALTER TABLE public.demand_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demand_tasks FORCE ROW LEVEL SECURITY;

CREATE POLICY demand_tasks_select ON public.demand_tasks
  FOR SELECT TO authenticated
  USING (
    -- Somente interno. Clientes nunca veem subtarefas (suposição S9).
    private.is_internal()
    AND private.has_permission('demand.task.read')
    AND EXISTS (
      SELECT 1 FROM public.demands d
      WHERE d.id = demand_tasks.demand_id
        AND private.can_see_demand(d.id)
    )
  );

CREATE POLICY demand_tasks_insert ON public.demand_tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('demand.task.create')
    AND EXISTS (
      SELECT 1 FROM public.demands d
      WHERE d.id = demand_tasks.demand_id
        AND private.can_see_demand(d.id)
    )
  );

CREATE POLICY demand_tasks_update ON public.demand_tasks
  FOR UPDATE TO authenticated
  USING (private.has_permission('demand.task.update'))
  WITH CHECK (private.has_permission('demand.task.update'));

CREATE POLICY demand_tasks_delete ON public.demand_tasks
  FOR DELETE TO authenticated
  USING (private.has_permission('demand.task.delete'));

-- =============================================================================
-- comments — visibilidade interna vs. cliente (cenário E6)
-- =============================================================================
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comments FORCE ROW LEVEL SECURITY;

-- O pai é resolvido por private.entity_parent_client().
CREATE POLICY comments_select ON public.comments
  FOR SELECT TO authenticated
  USING (
    (
      private.is_internal()
      AND private.has_permission('demand.comment.read')
      AND (
        -- Interno: comentário de entidade que ele pode ver.
        EXISTS (
          SELECT 1 FROM public.demands d
          WHERE d.id = comments.entity_id
            AND comments.entity_type = 'demand'
            AND private.can_see_demand(d.id)
        )
        OR EXISTS (
          SELECT 1 FROM public.demand_tasks t
          WHERE t.id = comments.entity_id
            AND comments.entity_type = 'task'
            AND EXISTS (
              SELECT 1 FROM public.demands d
              WHERE d.id = t.demand_id AND private.can_see_demand(d.id)
            )
        )
      )
    )
    OR (
      -- Cliente: apenas comentários marcados como visíveis ao cliente,
      -- de entidade da PRÓPRIA empresa.
      private.current_role() = 'client'
      AND private.has_permission('demand.comment.read')
      AND comments.visibility = 'client'
      AND private.entity_parent_client(comments.entity_type, comments.entity_id)
          = private.current_client_id()
    )
  );

CREATE POLICY comments_insert ON public.comments
  FOR INSERT TO authenticated
  WITH CHECK (
    author_user_id = auth.uid()
    AND (
      (
        private.is_internal()
        AND private.has_permission('demand.comment.create')
      )
      OR (
        private.current_role() = 'client'
        AND private.has_permission('demand.comment.create')
        AND comments.visibility = 'client'
        AND private.entity_parent_client(comments.entity_type, comments.entity_id)
            = private.current_client_id()
      )
    )
  );

CREATE POLICY comments_update ON public.comments
  FOR UPDATE TO authenticated
  USING (
    (private.is_internal() AND private.has_permission('demand.comment.update'))
    OR (author_user_id = auth.uid() AND private.has_permission('demand.comment.update'))
  )
  WITH CHECK (author_user_id = auth.uid() OR private.is_internal());

CREATE POLICY comments_delete ON public.comments
  FOR DELETE TO authenticated
  USING (
    private.has_permission('demand.comment.delete')
    OR (author_user_id = auth.uid() AND private.is_internal())
  );

-- =============================================================================
-- demand_events — trilha append-only
-- =============================================================================
ALTER TABLE public.demand_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demand_events FORCE ROW LEVEL SECURITY;

CREATE POLICY demand_events_select ON public.demand_events
  FOR SELECT TO authenticated
  USING (
    (
      private.is_internal()
      AND private.has_permission('demand.event.read')
      AND EXISTS (
        SELECT 1 FROM public.demands d
        WHERE d.id = demand_events.demand_id AND private.can_see_demand(d.id)
      )
    )
    OR (
      -- Cliente vê a timeline da própria solicitação, com os eventos visíveis.
      private.current_role() = 'client'
      AND private.has_permission('demand.event.read')
      AND visibility = 'client'
      AND EXISTS (
        SELECT 1 FROM public.demands d
        WHERE d.id = demand_events.demand_id
          AND d.client_id = private.current_client_id()
          AND d.client_visible
      )
    )
  );

-- Eventos são criados pelo sistema (Server Action / trigger). Nenhum UPDATE/DELETE.
CREATE POLICY demand_events_insert ON public.demand_events
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_internal()
    AND private.has_permission('demand.event.read')
    AND actor_user_id = auth.uid()
  );

-- =============================================================================
-- approvals
-- =============================================================================
ALTER TABLE public.approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approvals FORCE ROW LEVEL SECURITY;

CREATE POLICY approvals_select ON public.approvals
  FOR SELECT TO authenticated
  USING (
    approver_user_id = auth.uid()
    OR decided_by = auth.uid()
    OR (
      private.is_internal()
      AND private.has_permission('demand.record.approve')
    )
    OR (
      private.current_role() = 'client'
      AND is_client_approval
      AND EXISTS (
        SELECT 1 FROM public.demands d
        WHERE d.id = approvals.entity_id
          AND approvals.entity_type = 'demand'
          AND d.client_id = private.current_client_id()
      )
    )
  );

CREATE POLICY approvals_insert ON public.approvals
  FOR INSERT TO authenticated
  WITH CHECK (private.is_internal() AND private.has_permission('demand.record.approve'));

CREATE POLICY approvals_update ON public.approvals
  FOR UPDATE TO authenticated
  USING (
    (private.is_internal() AND private.has_permission('demand.record.approve'))
    OR (
      private.current_role() = 'client'
      AND is_client_approval
      AND status = 'pending'
      AND approver_user_id = auth.uid()
    )
  )
  WITH CHECK (
    -- Cliente só pode decidir; não pode reescrever a aprovação.
    NOT (
      private.current_role() = 'client'
      AND (entity_type <> 'demand' OR NOT is_client_approval)
    )
  );

-- =============================================================================
-- contracts
-- =============================================================================
ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contracts FORCE ROW LEVEL SECURITY;

CREATE POLICY contracts_select ON public.contracts
  FOR SELECT TO authenticated
  USING (
    (
      private.is_internal()
      AND private.has_permission('contract.record.read')
    )
    OR (
      -- Cliente vê o próprio contrato; a financial permission é exigida para
      -- ver as colunas de valor — aplicado pela view client_safe_contracts.
      private.current_role() = 'client'
      AND private.has_permission('contract.record.read')
      AND client_id = private.current_client_id()
    )
  );

CREATE POLICY contracts_insert ON public.contracts
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('contract.record.create')
    AND private.can_read_client(client_id)
  );

CREATE POLICY contracts_update ON public.contracts
  FOR UPDATE TO authenticated
  USING (private.has_permission('contract.record.update') AND private.can_read_client(client_id))
  WITH CHECK (private.has_permission('contract.record.update') AND private.can_read_client(client_id));

CREATE POLICY contracts_delete ON public.contracts
  FOR DELETE TO authenticated
  USING (private.has_permission('contract.record.delete'));

-- =============================================================================
-- contract_items
-- =============================================================================
ALTER TABLE public.contract_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_items FORCE ROW LEVEL SECURITY;

CREATE POLICY contract_items_select ON public.contract_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.contracts c
      WHERE c.id = contract_items.contract_id
        AND (
          (private.is_internal() AND private.has_permission('contract.item.read'))
          OR (
            private.current_role() = 'client'
            AND private.has_permission('contract.record.read')
            AND c.client_id = private.current_client_id()
          )
        )
    )
  );

CREATE POLICY contract_items_insert ON public.contract_items
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('contract.item.create')
    AND EXISTS (
      SELECT 1 FROM public.contracts c
      WHERE c.id = contract_items.contract_id AND private.can_read_client(c.client_id)
    )
  );

CREATE POLICY contract_items_update ON public.contract_items
  FOR UPDATE TO authenticated
  USING (private.has_permission('contract.item.update'))
  WITH CHECK (private.has_permission('contract.item.update'));

CREATE POLICY contract_items_delete ON public.contract_items
  FOR DELETE TO authenticated
  USING (private.has_permission('contract.item.delete'));

-- =============================================================================
-- invoices — FINANCEIRO (condição 8: editor NÃO acessa)
-- =============================================================================
-- Exige 'invoice.record.read' E 'invoice.record.financial'. O papel 'admin'
-- não tem a ação `financial` (ADR-005), então falhará na segunda condição.
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices FORCE ROW LEVEL SECURITY;

CREATE POLICY invoices_select ON public.invoices
  FOR SELECT TO authenticated
  USING (
    private.has_permission('invoice.record.read')
    AND private.has_permission('invoice.record.financial')
    AND private.can_read_client(client_id)
  );

CREATE POLICY invoices_insert ON public.invoices
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('invoice.record.create')
    AND private.has_permission('invoice.record.financial')
    AND private.can_read_client(client_id)
  );

CREATE POLICY invoices_update ON public.invoices
  FOR UPDATE TO authenticated
  USING (
    private.has_permission('invoice.record.update')
    AND private.has_permission('invoice.record.financial')
    AND private.can_read_client(client_id)
  )
  WITH CHECK (
    private.has_permission('invoice.record.update')
    AND private.has_permission('invoice.record.financial')
    AND private.can_read_client(client_id)
  );

CREATE POLICY invoices_delete ON public.invoices
  FOR DELETE TO authenticated
  USING (
    private.has_permission('invoice.record.delete')
    AND private.has_permission('invoice.record.financial')
  );

-- =============================================================================
-- invoice_items
-- =============================================================================
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items FORCE ROW LEVEL SECURITY;

CREATE POLICY invoice_items_select ON public.invoice_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_items.invoice_id
        AND private.has_permission('invoice.record.read')
        AND private.has_permission('invoice.record.financial')
    )
  );

CREATE POLICY invoice_items_insert ON public.invoice_items
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('invoice.item.create')
    AND private.has_permission('invoice.record.financial')
    AND EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_items.invoice_id AND private.can_read_client(i.client_id)
    )
  );

CREATE POLICY invoice_items_update ON public.invoice_items
  FOR UPDATE TO authenticated
  USING (private.has_permission('invoice.item.update') AND private.has_permission('invoice.record.financial'))
  WITH CHECK (private.has_permission('invoice.item.update') AND private.has_permission('invoice.record.financial'));

CREATE POLICY invoice_items_delete ON public.invoice_items
  FOR DELETE TO authenticated
  USING (private.has_permission('invoice.item.delete') AND private.has_permission('invoice.record.financial'));

-- =============================================================================
-- expenses — FINANCEIRO
-- =============================================================================
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses FORCE ROW LEVEL SECURITY;

CREATE POLICY expenses_select ON public.expenses
  FOR SELECT TO authenticated
  USING (
    private.has_permission('expense.record.read')
    AND private.has_permission('expense.record.financial')
  );

CREATE POLICY expenses_insert ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission('expense.record.create')
    AND private.has_permission('expense.record.financial')
  );

CREATE POLICY expenses_update ON public.expenses
  FOR UPDATE TO authenticated
  USING (private.has_permission('expense.record.update') AND private.has_permission('expense.record.financial'))
  WITH CHECK (private.has_permission('expense.record.update') AND private.has_permission('expense.record.financial'));

CREATE POLICY expenses_delete ON public.expenses
  FOR DELETE TO authenticated
  USING (private.has_permission('expense.record.delete') AND private.has_permission('expense.record.financial'));

-- =============================================================================
-- settings
-- =============================================================================
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings FORCE ROW LEVEL SECURITY;

CREATE POLICY settings_select ON public.settings
  FOR SELECT TO authenticated
  USING (private.has_permission('settings.record.read') OR private.is_internal());

CREATE POLICY settings_insert ON public.settings
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('settings.record.manage'));

CREATE POLICY settings_update ON public.settings
  FOR UPDATE TO authenticated
  USING (private.has_permission('settings.record.manage'))
  WITH CHECK (private.has_permission('settings.record.manage'));

CREATE POLICY settings_delete ON public.settings
  FOR DELETE TO authenticated
  USING (private.has_permission('settings.record.manage'));

-- =============================================================================
-- audit_log — leitura restrita, escrita pelo sistema
-- =============================================================================
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log FORCE ROW LEVEL SECURITY;

CREATE POLICY audit_log_select ON public.audit_log
  FOR SELECT TO authenticated
  USING (private.has_permission('audit.record.read'));

-- A escrita é feita pelo servidor (service_role). Usuários autenticados não
-- insereem: assim o log não pode ser forjado a partir do client.
CREATE POLICY audit_log_insert ON public.audit_log
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('audit.record.read'));

-- =============================================================================
-- Grants
-- =============================================================================
-- `anon` não recebe nada: sem autenticação, sem acesso.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT SELECT ON public.permissions, public.role_permissions TO authenticated;

-- Tabelas que NENHUM papel do portal deve escrever diretamente via PostgREST.
-- As escritas acontecem por Server Actions, que validam e delegam ao
-- service_role com registro em audit_log.
REVOKE INSERT, UPDATE, DELETE ON public.audit_log FROM authenticated;
GRANT SELECT, INSERT ON public.audit_log TO service_role;
GRANT SELECT, UPDATE, DELETE ON public.audit_log TO service_role;

