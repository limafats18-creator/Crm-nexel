-- =============================================================================
-- 20260101000002 — Enums do domínio
-- =============================================================================
-- Enums nativos do Postgres: o valor é validado no banco, não só na aplicação.
-- Regra: nunca remover um valor em uso. Novos valores entram por migration
-- `ALTER TYPE ... ADD VALUE`.
-- =============================================================================

-- Papéis do sistema. Mantidos em paridade com src/lib/permissions/catalog.ts
-- (ROLES). A verificação de paridade roda no CI.
CREATE TYPE app_role AS ENUM ('owner', 'admin', 'editor', 'client');

CREATE TYPE user_status AS ENUM ('active', 'invited', 'suspended');

CREATE TYPE client_status AS ENUM (
  'prospect',
  'active',
  'onboarding',
  'churned',
  'inactive'
);

CREATE TYPE demand_type AS ENUM (
  'video',
  'foto',
  'post',
  'carrossel',
  'copy',
  'arte',
  'site',
  'outro'
);

CREATE TYPE demand_priority AS ENUM ('baixa', 'media', 'alta', 'urgente');

CREATE TYPE demand_source AS ENUM ('portal', 'interno', 'email', 'formulario');

CREATE TYPE task_status AS ENUM ('todo', 'doing', 'review', 'done', 'blocked');

CREATE TYPE content_format AS ENUM (
  'reels',
  'tiktok',
  'instagram_post',
  'story',
  'youtube',
  'carousel',
  'copy',
  'art'
);

CREATE TYPE contract_type AS ENUM ('retainer', 'project', 'licensing', 'media_buy');

CREATE TYPE contract_status AS ENUM (
  'draft',
  'sent',
  'awaiting_signature',
  'signed',
  'active',
  'suspended',
  'cancelled',
  'expired'
);

-- ADR-002 (D-P1): cobrança híbrida.
-- `retainer` = mensalidade fixa com escopo definido;
-- `project`   = projeto pontual, escopo fechado, sem recorrência.
CREATE TYPE billing_cycle AS ENUM ('monthly', 'quarterly', 'biannual', 'yearly', 'once');

-- ADR-002: origem da receita, para separar base de excedente.
CREATE TYPE invoice_source AS ENUM ('contract_cycle', 'excess', 'project', 'manual');

CREATE TYPE invoice_status AS ENUM (
  'rascunho',
  'emitida',
  'vencida',
  'paga',
  'parcial',
  'cancelada'
);

CREATE TYPE expense_status AS ENUM ('rascunho', 'pendente', 'paga', 'vencida', 'cancelada');

CREATE TYPE file_visibility AS ENUM ('internal', 'client');

CREATE TYPE comment_visibility AS ENUM ('internal', 'client');

CREATE TYPE approval_status AS ENUM ('pending', 'approved', 'rejected', 'cancelled');

-- ADR-002: `blocks_billing` distingue aprovação editorial de aprovação
-- financeira. Excedente só é faturável com aprovação registrada.
CREATE TYPE approval_entity AS ENUM (
  'demand',
  'delivery',
  'contract',
  'invoice_item',
  'onboarding_form'
);

-- ADR-003 (D-P2): ciclo de vida do formulário de onboarding.
CREATE TYPE onboarding_status AS ENUM (
  'pending',
  'sent',
  'in_progress',
  'submitted',
  'approved'
);

-- ADR-006 (D-P5): política de retenção por categoria de dado.
CREATE TYPE retention_action AS ENUM ('archive', 'purge', 'block');

CREATE TYPE retention_legal_basis AS ENUM (
  'fiscal',
  'legal',
  'contractual',
  'operational',
  'lgpd',
  'audit'
);

