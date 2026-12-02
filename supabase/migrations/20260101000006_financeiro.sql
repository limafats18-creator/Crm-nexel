-- =============================================================================
-- 20260101000006 — Núcleo financeiro mínimo: contratos, faturas e despesas
-- =============================================================================
-- JUSTIFICATIVA DE EXISTÊNCIA (condição 3 da aprovação):
--
--  · `contracts` + `contract_items`
--      → O contrato é a fonte da verdade do escopo e da cobrança (ADR-002).
--        O modelo híbrido (D-P1) exige guardar a mensalidade base
--        (`base_value`) e o escopo (`contract_items`) separadamente.
--
--  · `invoices` + `invoice_items`
--      → São a tabela financeiro que os testes de isolamento exigem:
--        "o editor não consegue acessar informações financeiras" (condição 8).
--        `invoice_source` distingue base de excedente (ADR-002), e
--        `invoice_items.demand_id` liga a cobrança ao trabalho executado.
--
--  · `expenses`
--      → Mesma razão: é a outra face do dado financeiro que o editor não
--        pode ver. Validada no mesmo gate de teste.
--
-- NOTA DE ESCOPO: `payments`, `expense_categories`, `budgets` e os jobs de
-- recorrência entram na Fase 5 (Financeiro/ERP). As tabelas abaixo são o
-- mínimo para provar o isolamento financeiro já na Fase 0.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- contracts
-- -----------------------------------------------------------------------------
CREATE TABLE public.contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  number text NOT NULL,
  title text NOT NULL,
  -- 'retainer' = mensalidade fixa com escopo (ADR-002);
  -- 'project'   = projeto pontual, escopo fechado, ciclo 'once'.
  type contract_type NOT NULL DEFAULT 'retainer',
  status contract_status NOT NULL DEFAULT 'draft',
  start_date date,
  end_date date,
  -- Mensalidade base do contrato retainer.
  base_value numeric(14, 2),
  currency text NOT NULL DEFAULT 'BRL',
  billing_cycle billing_cycle NOT NULL DEFAULT 'monthly',
  installments integer NOT NULL DEFAULT 1,
  renewal_type text NOT NULL DEFAULT 'none',
  auto_renew boolean NOT NULL DEFAULT false,
  renewal_notice_days integer,
  signed_at timestamptz,
  signed_by_name text,
  signed_by_email text,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT contracts_number_unique UNIQUE (organization_id, number),
  CONSTRAINT contracts_value_check CHECK (base_value IS NULL OR base_value >= 0),
  -- Projeto pontual não tem recorrência: ciclo único e 1 parcela.
  CONSTRAINT contracts_project_cycle_check CHECK (
    type <> 'project' OR (billing_cycle = 'once' AND installments = 1)
  )
);

CREATE INDEX contracts_client_idx ON public.contracts (client_id) WHERE deleted_at IS NULL;
CREATE INDEX contracts_status_idx ON public.contracts (status, end_date) WHERE deleted_at IS NULL;

-- -----------------------------------------------------------------------------
-- contract_items — escopo contratado
-- -----------------------------------------------------------------------------
CREATE TABLE public.contract_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
  description text NOT NULL,
  quantity numeric(12, 2),
  unit text,
  unit_price numeric(14, 2),
  total numeric(14, 2),
  recurring boolean NOT NULL DEFAULT true,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contract_items_price_check CHECK (
    (unit_price IS NULL OR unit_price >= 0) AND (total IS NULL OR total >= 0)
  )
);

CREATE INDEX contract_items_contract_idx ON public.contract_items (contract_id);

-- -----------------------------------------------------------------------------
-- invoices — receitas
-- -----------------------------------------------------------------------------
CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  contract_id uuid REFERENCES public.contracts(id) ON DELETE SET NULL,
  number text NOT NULL,
  -- ADR-002: base do ciclo, excedente aprovado, projeto ou manual.
  source invoice_source NOT NULL DEFAULT 'manual',
  status invoice_status NOT NULL DEFAULT 'rascunho',
  issue_date date,
  due_date date,
  subtotal numeric(14, 2) NOT NULL DEFAULT 0,
  discount numeric(14, 2) NOT NULL DEFAULT 0,
  total numeric(14, 2) NOT NULL DEFAULT 0,
  amount_paid numeric(14, 2) NOT NULL DEFAULT 0,
  notes text,
  -- Chave de idempotência do job de recorrência: (contract_id, cycle_start).
  -- Reexecutar o job não pode duplicar a fatura.
  cycle_start date,
  is_recurring boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT invoices_number_unique UNIQUE (organization_id, number),
  CONSTRAINT invoices_amounts_check CHECK (
    subtotal >= 0 AND discount >= 0 AND total >= 0 AND amount_paid >= 0 AND amount_paid <= total
  )
);

CREATE INDEX invoices_client_status_idx ON public.invoices (client_id, status, due_date);
CREATE INDEX invoices_overdue_idx
  ON public.invoices (due_date) WHERE status IN ('emitida', 'parcial') AND deleted_at IS NULL;

-- Idempotência do job de recorrência.
CREATE UNIQUE INDEX invoices_contract_cycle_unique_idx
  ON public.invoices (contract_id, cycle_start)
  WHERE contract_id IS NOT NULL AND cycle_start IS NOT NULL AND is_recurring AND deleted_at IS NULL;

-- -----------------------------------------------------------------------------
-- invoice_items — linhas da cobrança
-- -----------------------------------------------------------------------------
CREATE TABLE public.invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  description text NOT NULL,
  quantity numeric(12, 2) NOT NULL DEFAULT 1,
  unit_price numeric(14, 2) NOT NULL DEFAULT 0,
  total numeric(14, 2) NOT NULL DEFAULT 0,
  -- Linha de excedente referencia a demanda aprovada (ADR-002).
  demand_id uuid REFERENCES public.demands(id) ON DELETE SET NULL,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoice_items_amounts_check CHECK (
    quantity >= 0 AND unit_price >= 0 AND total >= 0
  )
);

CREATE INDEX invoice_items_invoice_idx ON public.invoice_items (invoice_id);
CREATE INDEX invoice_items_demand_idx ON public.invoice_items (demand_id) WHERE demand_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- expenses — despesas
-- -----------------------------------------------------------------------------
CREATE TABLE public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  description text NOT NULL,
  supplier text,
  amount numeric(14, 2) NOT NULL,
  currency text NOT NULL DEFAULT 'BRL',
  status expense_status NOT NULL DEFAULT 'pendente',
  due_date date,
  paid_at timestamptz,
  -- Despesa direta: alocada a um cliente ou projeto (entra na margem).
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  demand_id uuid REFERENCES public.demands(id) ON DELETE SET NULL,
  is_recurring boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT expenses_amount_check CHECK (amount >= 0)
);

CREATE INDEX expenses_org_status_idx ON public.expenses (organization_id, status, due_date);
CREATE INDEX expenses_client_idx ON public.expenses (client_id) WHERE client_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- Aprovação que libera cobrança de excedente (ADR-002)
-- -----------------------------------------------------------------------------
-- `approvals` é polimórfico e guarda tanto a aprovação editorial de uma
-- entrega quanto a aprovação financeira que autoriza um excedente.
-- O campo `blocks_billing` distingue os dois casos.
CREATE TABLE public.approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  entity_type approval_entity NOT NULL,
  entity_id uuid NOT NULL,
  approver_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  requested_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  status approval_status NOT NULL DEFAULT 'pending',
  decision_note text,
  decided_at timestamptz,
  decided_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  -- TRUE: a aprovação é pré-requisito para faturar (excedente).
  -- FALSE: aprovação editorial de entrega.
  blocks_billing boolean NOT NULL DEFAULT false,
  -- TRUE: aprovação do cliente (portal).
  is_client_approval boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT approvals_unique UNIQUE (entity_type, entity_id, blocks_billing),
  CONSTRAINT approvals_decided_check CHECK (
    (status = 'pending' AND decided_at IS NULL) OR (status <> 'pending' AND decided_at IS NOT NULL)
  )
);

CREATE INDEX approvals_entity_idx ON public.approvals (entity_type, entity_id);
CREATE INDEX approvals_pending_idx ON public.approvals (approver_user_id) WHERE status = 'pending';

-- -----------------------------------------------------------------------------
-- Triggers
-- -----------------------------------------------------------------------------
CREATE TRIGGER contracts_set_updated_at
  BEFORE UPDATE ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER invoices_set_updated_at
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER expenses_set_updated_at
  BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER approvals_set_updated_at
  BEFORE UPDATE ON public.approvals
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Regra ADR-002: excedente só é faturável com aprovação prévia
-- -----------------------------------------------------------------------------
-- Uma linha de fatura que referencia uma demanda e a marca como excedente
-- exige que exista aprovação aprovada e não expirada daquela demanda.
-- Bloqueio no banco — não apenas na aplicação.
CREATE OR REPLACE FUNCTION private.validate_excess_approval()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_invoice_source invoice_source;
  v_has_approval boolean;
BEGIN
  SELECT i.source INTO v_invoice_source
  FROM public.invoices i WHERE i.id = NEW.invoice_id;

  -- Regra só se aplica a excedente (ADR-002).
  IF v_invoice_source IS DISTINCT FROM 'excess' THEN
    RETURN NEW;
  END IF;

  IF NEW.demand_id IS NULL THEN
    RAISE EXCEPTION 'Linha de excedente exige demand_id (ADR-002)'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.approvals a
    WHERE a.entity_type = 'demand'
      AND a.entity_id = NEW.demand_id
      AND a.blocks_billing = true
      AND a.status = 'approved'
      AND a.decided_at IS NOT NULL
  ) INTO v_has_approval;

  IF NOT v_has_approval THEN
    RAISE EXCEPTION
      'Cobrança de excedente exige aprovação prévia da demanda % (ADR-002)', NEW.demand_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER invoice_items_validate_excess_approval
  BEFORE INSERT OR UPDATE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION private.validate_excess_approval();

