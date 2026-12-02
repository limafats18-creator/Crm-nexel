# 03 — Modelo Relacional do Banco de Dados

PostgreSQL 15+ via Supabase. Convenções:

- PK: `uuid` com `gen_random_uuid()` (default `uuid_generate_v4` do `pgcrypto`).
- FK: `ON DELETE RESTRICT` por padrão; `CASCADE` apenas onde o filho não tem valor próprio (ex.: linhas de join).
- `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at` por trigger.
- `deleted_at timestamptz` para *soft delete* onde há histórico/auditoria (demandas, clientes, contratos, arquivos, usuários).
- Datas de negócio: `date`. Instantes de auditoria/evento: `timestamptz`.
- Dinheiro: `numeric(14,2)` — **jamais float**.
- Enums: tipos `CREATE TYPE` nativos do Postgres (validados no banco, não apenas na aplicação).
- Toda tabela exposta ao cliente tem `client_id`.
- RLS habilitado em 100 % das tabelas (ver [02](02-permissoes.md)).

---

## 1. Mapa de entidades por domínio

### 1.1 Identidade, organização e permissões

```
organizations(id PK, name, slug UNIQUE, timezone default 'America/Sao_Paulo',
              currency default 'BRL', logo_file_id FK→files, settings jsonb, created_at, updated_at)

app_users(id PK = auth.users.id, organization_id FK→organizations, email UNIQUE,
          full_name, avatar_file_id FK→files, phone, job_title,
          role app_role NOT NULL,             -- owner|admin|editor|client
          status user_status default 'active',-- active|invited|suspended
          is_freelancer boolean default false,
          hourly_rate numeric(12,2),           -- interno; nunca visível a client
          created_at, updated_at, deleted_at)

memberships(id PK, user_id FK→app_users, organization_id FK→organizations,
            client_id FK→clients NULL,         -- preenchido quando role='client'
            role app_role, created_at,
            UNIQUE (user_id, organization_id, client_id))

permissions(key PK,           -- 'demand.update'
            module, action, description)

role_permissions(role, permission_key, allowed bool,
                 PRIMARY KEY (role, permission_key))

custom_roles(id PK, organization_id FK, key, name, description,
             created_by, created_at, deleted_at)

custom_role_permissions(custom_role_id FK, permission_key, allowed bool, PRIMARY KEY(...))
```

**Nota de modelagem:** `app_users` espelha `auth.users` (id idêntico). O papel vive no banco, **não** em claim do JWT — assim alterar o papel é imediato, sem esperar expirar o token. O JWT carrega apenas `sub`; cada query resolve o papel via `private.current_role()`.

### 1.2 CRM

```
leads(id PK, organization_id FK, name, company_name, email, phone, whatsapp,
      source lead_source,           -- instagram|indicacao|site|evento|outro
      stage_id FK→pipeline_stages,  -- NULL enquanto não classificado
      title, description,
      estimated_value numeric(14,2), currency,
      owner_user_id FK→app_users,   -- responsável
      temperature lead_temperature,  -- hot|warm|cold
      lost_reason text,
      converted_client_id FK→clients NULL,
      converted_at timestamptz,
      next_action_at timestamptz, next_action_note,
      position integer,              -- ordenação no pipeline
      created_by, created_at, updated_at, deleted_at)

lead_activities(id PK, lead_id FK→leads, type activity_type,
                -- call|email|meeting|whatsapp|note|stage_change|proposal
                title, body, occurred_at, due_at, completed_at,
                owner_user_id FK→app_users, created_by, created_at)

pipeline_stages(id PK, organization_id FK, key, name, color,
                position integer, probability numeric(5,2),
                is_won bool, is_lost bool, created_at)

lead_stage_history(id PK, lead_id, from_stage_id, to_stage_id, moved_by, note, created_at)
```

### 1.3 Clientes

```
clients(id PK, organization_id FK, name, legal_name, document_type, document,
        segment, description, logo_file_id FK→files,
        owner_user_id FK→app_users,           -- account manager
        status client_status,                 -- prospect|active|onboarding|churned|inactive
        health_score numeric(5,2),            -- calculado (0-100)
        health_label,                          -- risco|atenção|saudável
        onboarded_at timestamptz,
        contract_start_date, contract_end_date,
        created_by, created_at, updated_at, deleted_at)

client_contacts(id PK, client_id FK→clients, name, email, phone, whatsapp,
                role_title, is_primary bool,
                app_user_id FK→app_users NULL,  -- preenchido ao criar acesso ao portal
                can_submit_demand bool default true,
                can_approve bool default true,
                created_at, updated_at, deleted_at)

client_settings(client_id PK FK→clients,  -- 1:1, guarda preferências operacionais
                timezone, notification_email, notification_whatsapp,
                approval_required bool default true,
                sla_policy jsonb, created_at, updated_at)
```

### 1.4 Contratos

```
contracts(id PK, organization_id FK, client_id FK→clients,
          number UNIQUE,           -- 'CT-2026-001'
          title, type contract_type, -- retainer|project|licensing|media_buy
          status contract_status,   -- draft|sent|awaiting_signature|signed|active|suspended|cancelled|expired
          start_date, end_date,
          renewal_type contract_renewal, -- none|auto|manual
          auto_renew bool, renewal_notice_days int,
          base_value numeric(14,2), currency,
          billing_cycle billing_cycle, -- monthly|quarterly|biannual|yearly|once
          installments integer,
          signed_at, signed_by_name, signed_by_email,
          signature_file_id FK→files,      -- PDF assinado
          document_file_id FK→files,       -- minuta
          owner_user_id FK→app_users,
          created_by, created_at, updated_at, deleted_at)

contract_items(id PK, contract_id FK→contracts, description,
               quantity numeric(12,2), unit, unit_price numeric(14,2),
               total numeric(14,2), recurring bool, position, created_at)

contract_deliverables(id PK, contract_id FK→contracts, name, description,
                      type deliverable_type,   -- video|reels|post|story|carrossel|relatorio
                      quantity_per_cycle integer, cycle billing_cycle,
                      sla_days integer, position, created_at)

contract_events(id PK, contract_id FK, event_type,  -- signed|renewed|cancelled|suspended|expired|upgraded
                amount numeric(14,2), note, occurred_at, created_by)
```

### 1.5 Onboarding

```
onboarding_templates(id PK, organization_id FK, name, description,
                     version integer, is_active bool,
                     sections jsonb,          -- [{key,title,description,order}]
                     fields jsonb,            -- [{key,type,label,required,options,...}]
                     created_by, created_at, updated_at)

onboarding_forms(id PK, client_id FK→clients, template_id FK→onboarding_templates,
                 status onboarding_status,  -- pending|sent|in_progress|submitted|approved
                 token text UNIQUE,         -- link público do formulário
                 sent_at, opened_at, submitted_at, submitted_by FK→app_users,
                 reviewed_at, reviewed_by FK→app_users,
                 answers jsonb,              -- snapshot das respostas no submit
                 created_at, updated_at)

onboarding_responses(id PK, form_id FK→onboarding_forms, field_key, value jsonb,
                     answer_text text,          -- busca full-text
                     created_by, created_at)

reference_cards(id PK, organization_id FK, title, description,
                image_file_id FK→files, video_file_id FK→files,
                url, tags text[], category,  -- estilo|roteiro|visual|tom
                position, created_at)      -- biblioteca de referências visuais (cartões)

client_reference_selections(id PK, form_id FK→onboarding_forms,
                            reference_card_id FK→reference_cards NULL,
                            file_id FK→files NULL,           -- referência enviada pelo cliente
                            note, source selection_source,  -- agency|client
                            created_at)
```

### 1.6 Projetos

```
projects(id PK, client_id FK→clients, contract_id FK→contracts NULL,
         name, description, code,
         status project_status,     -- planning|active|paused|done|cancelled
         manager_user_id FK→app_users,
         start_date, end_date, deadline,
         budget numeric(14,2), currency,
         created_by, created_at, updated_at, deleted_at)

project_members(project_id FK, user_id FK→app_users,
                role project_member_role,  -- manager|editor|reviewer|viewer
                added_by, created_at,
                PRIMARY KEY (project_id, user_id))

project_deliverables(id PK, project_id FK, contract_deliverable_id FK NULL,
                     demand_id FK NULL, name, type, status, due_date, created_at)
```

### 1.7 Workflow, demandas e tarefas

```
workflow_stages(id PK, organization_id FK, key, name, color,
                position integer, is_initial bool, is_terminal bool,
                requires_approval bool, blocks_client bool,
                default_sla_hours integer, is_active bool,
                created_at, updated_at)

workflow_transitions(id PK, stage_id FK→workflow_stages,
                     to_stage_id FK→workflow_stages,
                    -- matriz de transições permitidas
                     allowed_roles app_role[],
                     requires_comment bool, position, created_at)

demands(id PK, organization_id FK, client_id FK→clients, project_id FK→projects NULL,
        code text,                    -- 'D-2026-0001'
        title, description,
        type demand_type,             -- video|foto|post|carrossel|copy|arte|site|outro
        priority demand_priority,     -- baixa|media|alta|urgente
        stage_id FK→workflow_stages,
        source demand_source,         -- portal|interno|email|formulario
        requester_contact_id FK→client_contacts NULL,
        created_by FK→app_users,
        assignee_user_id FK→app_users NULL,
        reviewer_user_id FK→app_users NULL,   -- aprovador
        priority_deadline timestamptz, due_date, started_at, completed_at,
        estimated_hours numeric(8,2), actual_hours numeric(8,2),
        progress integer default 0,
        is_paused bool, paused_at, pause_reason,
        client_visible bool default true,
        approved_at, approved_by FK→app_users,
        rejection_reason,
        position numeric(12,4),        -- ordenação dentro do kanban (ordem fracionária)
        created_at, updated_at, deleted_at)

demand_tasks(id PK, demand_id FK→demands, title, description,
             assignee_user_id FK→app_users NULL,
             status task_status,        -- todo|doing|review|done|blocked
             position integer,
             due_date, completed_at, completed_by FK→app_users,
             estimated_hours numeric(8,2), actual_hours numeric(8,2),
             is_billable bool default true,
             created_by, created_at, updated_at, deleted_at)

demand_dependencies(id PK, demand_id FK, depends_on_demand_id FK, created_at,
                    PRIMARY KEY (demand_id, depends_on_demand_id),
                    CHECK (demand_id <> depends_on_demand_id))

demand_events(id PK, demand_id FK→demands, event_type,
              from_stage_id, to_stage_id, actor_user_id FK→app_users,
              visibility event_visibility,  -- internal|client
              payload jsonb, note,
              created_at)
```

### 1.8 Comentários, menções, aprovações

```
comments(id PK, organization_id FK, client_id FK→clients NULL,
         entity_type comment_entity,   -- demand|task|file|contract|client|onboarding_form
         entity_id uuid,
         author_user_id FK→app_users,
         body text NOT NULL,
         parent_id FK→comments NULL,   -- thread
         visibility comment_visibility,-- internal|client
         is_resolved bool, resolved_at, resolved_by,
         edited_at, deleted_at,
         created_at)

mentions(id PK, comment_id FK→comments, mentioned_user_id FK→app_users,
         notified_at, read_at,
         UNIQUE (comment_id, mentioned_user_id))

approvals(id PK, organization_id FK, entity_type approval_entity, entity_id uuid,
          approver_user_id FK→app_users, requested_by FK→app_users,
          status approval_status,        -- pending|approved|rejected|cancelled
          decision_note, decided_at, decided_by FK→app_users,
          is_client_approval bool default false,
          created_at)
```

### 1.9 Produção de conteúdo

```
content_items(id PK, demand_id FK→demands NULL, client_id FK→clients,
              project_id FK→projects NULL,
              name, description, format content_format,
              -- reels|tiktok|instagram_post|story|youtube|carousel|copy|art
              channel, duration_seconds integer,
              script text, caption text, hashtags text[],
              status content_status,   -- idea|script|recording|editing|review|approved|published|archived
              publish_date date, published_at,
              metrics jsonb,           -- snapshot de desempenho
              created_by, created_at, updated_at, deleted_at)

content_versions(id PK, content_item_id FK→content_items, version integer,
                 file_id FK→files, thumbnail_file_id FK→files NULL,
                 notes, duration_seconds integer,
                 status version_status,   -- draft|in_review|changes_requested|approved|rejected
                 created_by, created_at,
                 UNIQUE (content_item_id, version))

deliveries(id PK, demand_id FK→demands, content_item_id FK→content_items NULL,
           version_id FK→content_versions NULL,
           title, description, delivery_type deliverable_type,
           status delivery_status,   -- pending|internal_review|client_review|approved|delivered|rejected
           client_visible bool default false,
           delivered_at, delivered_by FK→app_users,
           due_date, created_at, updated_at)

delivery_comments(id PK, delivery_id FK→deliveries, author_user_id FK→app_users,
                  body, attachment_file_id FK→files NULL,
                  timecode_seconds integer, created_at)  -- feedback pontual no vídeo

content_metrics(id PK, content_item_id FK→content_items,
                platform, period_start date, period_end date,
                impressions integer, reach integer, views integer,
                likes integer, comments_count integer, shares integer,
                saves integer, clicks integer,
                watch_time_seconds bigint,
                spend numeric(14,2), revenue numeric(14,2),
                created_at,
                UNIQUE (content_item_id, platform, period_start))
```

### 1.10 Central de arquivos

```
files(id PK, organization_id FK, client_id FK→clients NULL,
      bucket text, path text UNIQUE,    -- '{client_id}/{folder}/{uuid}.{ext}'
      name, mime_type, size_bytes bigint, checksum,
      kind file_kind,                   -- video|image|audio|document|archive|other
      storage_path text,                -- caminho no Supabase Storage
      owner_user_id FK→app_users,
      visibility file_visibility,       -- internal|client
      folder_id FK→file_folders NULL,
      duration_seconds integer,
      width integer, height integer,
      uploaded_by FK→app_users, created_at, updated_at, deleted_at)

file_folders(id PK, client_id FK→clients NULL, parent_id FK→file_folders NULL,
             name, created_by, created_at, deleted_at)

file_links(id PK, file_id FK→files,
            entity_type link_entity,    -- demand|task|delivery|comment|contract|client|content_item
            entity_id uuid,
            created_by, created_at,
            UNIQUE (file_id, entity_type, entity_id))

file_versions(id PK, file_id FK→files, version integer, storage_path,
              created_by, created_at)   -- histórico de versões de um mesmo arquivo
```

### 1.11 Equipe

```
team_members(id PK, app_user_id FK→app_users UNIQUE,
             role_title, department, specialties text[],
             weekly_hours numeric(6,2), utilization_target numeric(5,2),
             cost_per_hour numeric(12,2), hired_at,
             is_active bool, created_at, updated_at)

time_entries(id PK, app_user_id FK→app_users, demand_id FK→demands NULL,
             task_id FK→demand_tasks NULL, project_id FK→projects NULL,
             worked_on date, minutes integer, billable bool,
             description, created_at)

team_availability(id PK, app_user_id FK, weekday smallint,
                  start_time, end_time, available bool,
                  UNIQUE (app_user_id, weekday, start_time))
```

### 1.12 Financeiro

```
invoices(id PK, organization_id FK, client_id FK→clients,
         contract_id FK→contracts NULL,
         number text UNIQUE, series, type invoice_type,  -- receita|despesa
         status invoice_status,     -- rascunho|emitida|vencida|paga|cancelada|parcial
         issue_date date, due_date date, paid_at timestamptz,
         subtotal numeric(14,2), discount numeric(14,2),
         tax numeric(14,2), total numeric(14,2), amount_paid numeric(14,2),
         notes, external_ref,               -- NF/nº da ferramenta externa
         is_recurring bool, recurrence_rule text,
         created_by, created_at, updated_at, deleted_at)

invoice_items(id PK, invoice_id FK→invoices, description,
              quantity numeric(12,2), unit_price numeric(14,2),
              total numeric(14,2), demand_id FK→demands NULL,
              position integer, created_at)

payments(id PK, invoice_id FK→invoices, amount numeric(14,2),
         method payment_method,   -- pix|boleto|transferencia|cartao|cheque|outro
         paid_at timestamptz, reference, notes,
         created_by, created_at)

expenses(id PK, organization_id FK, description, category_id FK→expense_categories,
         supplier, amount numeric(14,2), currency,
         due_date date, paid_at, status expense_status,
         project_id FK→projects NULL, client_id FK→clients NULL,
         demand_id FK→demands NULL,
         is_recurring bool, recurrence_rule text,
         document_file_id FK→files, recurring_parent_id FK→expenses NULL,
         created_by, created_at, updated_at, deleted_at)

expense_categories(id PK, organization_id FK, name, kind expense_kind,
                   -- despesa_fixa|despesa_variavel|custo_direto
                   parent_id FK→expense_categories NULL,
                   color, created_at)

budgets(id PK, organization_id FK, year int, month int NULL,
        category_id FK→expense_categories NULL, amount numeric(14,2),
        created_at, UNIQUE (year, month, category_id))
```

### 1.13 Indicadores, LTV e retenção

```
metric_snapshots(id PK, organization_id FK, period date,   -- 1º dia do mês
                 metric_key text, scope_type, scope_id uuid NULL,
                 value numeric(18,6), dimensions jsonb,
                 computed_at timestamptz,
                 UNIQUE (period, metric_key, scope_type, scope_id))

client_health_history(id PK, client_id FK→clients, period date,
                      score numeric(5,2), label,
                      factors jsonb, created_at,
                      UNIQUE (client_id, period))
```

### 1.14 Notificações

```
notifications(id PK, user_id FK→app_users,
              type notification_type, title, body,
              entity_type, entity_id,
              action_url, action_label,
              channel notification_channel,   -- in_app|email|whatsapp
              read_at, sent_at, delivered_at, failed_at,
              payload jsonb, created_at)

notification_preferences(id PK, user_id FK→app_users,
                         channel, type notification_type,
                         enabled bool, digest frequency,
                         PRIMARY KEY (user_id, channel, type))

notification_templates(id PK, organization_id FK, key, channel,
                       subject, body_template, is_active,
                       PRIMARY KEY (organization_id, key, channel))
```

### 1.15 Assistente de IA

```
ai_conversations(id PK, user_id FK→app_users, client_id FK→clients NULL,
                 title, context jsonb, created_at, updated_at)

ai_messages(id PK, conversation_id FK→ai_conversations,
            role ai_role,      -- user|assistant|tool
            content text, tool_calls jsonb, tool_results jsonb,
            model, input_tokens int, output_tokens int,
            feedback smallint,   -- 1..5
            created_at)

ai_knowledge(id PK, organization_id FK, source_type, source_id uuid,
             title, content text, embedding vector(1536),
             metadata jsonb, created_at)
```

### 1.16 Auditoria, configurações, auditoria de sessão

```
audit_log(id PK, organization_id FK, actor_user_id FK→app_users,
          action text, entity_type, entity_id,
          before_state jsonb, after_state jsonb,
          ip inet, user_agent text,
          created_at)                          -- append-only

settings(id PK, organization_id FK, key, value jsonb,
         description, updated_by, updated_at,
         UNIQUE (organization_id, key))

login_events(id PK, user_id FK→app_users, event login_event_type,
             ip, user_agent, created_at)
```

---

## 2. Diagrama ER — núcleo operacional

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ APP_USERS : has
    ORGANIZATIONS ||--o{ CLIENTS : has
    APP_USERS ||--o{ MEMBERSHIPS : has
    CLIENTS ||--o{ MEMBERSHIPS : links

    CLIENTS ||--o{ CLIENT_CONTACTS : has
    CLIENTS ||--o{ CONTRACTS : signs
    CLIENTS ||--o{ PROJECTS : owns
    CLIENTS ||--o{ DEMANDS : requests
    CLIENTS ||--o{ INVOICES : billed

    CONTRACTS ||--o{ CONTRACT_ITEMS : includes
    CONTRACTS ||--o{ CONTRACT_DELIVERABLES : defines
    CONTRACTS ||--o{ PROJECTS : funds
    CONTRACTS ||--o{ ONBOARDING_FORMS : triggers

    ONBOARDING_TEMPLATES ||--o{ ONBOARDING_FORMS : instantiates
    ONBOARDING_FORMS ||--o{ ONBOARDING_RESPONSES : contains
    ONBOARDING_FORMS ||--o{ CLIENT_REFERENCE_SELECTIONS : collects
    REFERENCE_CARDS ||--o{ CLIENT_REFERENCE_SELECTIONS : referenced

    PROJECTS ||--o{ PROJECT_MEMBERS : has
    PROJECTS ||--o{ DEMANDS : groups
    PROJECTS ||--o{ PROJECT_DELIVERABLES : plans

    DEMANDS ||--o{ DEMAND_TASKS : breaks_into
    DEMANDS ||--o{ DEMAND_DEPENDENCIES : depends
    DEMANDS ||--o{ DEMAND_EVENTS : history
    DEMANDS ||--o{ DELIVERIES : produces
    DEMANDS ||--o{ TIME_ENTRIES : consumes
    DEMANDS ||--o{ COMMENTS : discussed

    WORKFLOW_STAGES ||--o{ DEMANDS : classifies
    WORKFLOW_STAGES ||--o{ WORKFLOW_TRANSITIONS : allows

    CONTENT_ITEMS ||--o{ CONTENT_VERSIONS : versions
    CONTENT_ITEMS ||--o{ CONTENT_METRICS : measured
    DELIVERIES ||--o{ DELIVERY_COMMENTS : feedback

    FILES ||--o{ FILE_LINKS : attached_to
    FILES ||--o{ FILE_FOLDERS : organized_in
```

## 3. Diagrama ER — fluxo comercial → financeiro

```mermaid
erDiagram
    PIPELINE_STAGES ||--o{ LEADS : classifies
    LEADS ||--o{ LEAD_ACTIVITIES : tracks
    LEADS ||--o| CLIENTS : converts_to
    LEADS ||--o{ LEAD_STAGE_HISTORY : moves

    CLIENTS ||--o{ CONTRACTS : has
    CONTRACTS ||--o{ INVOICES : generates
    INVOICES ||--o{ INVOICE_ITEMS : contains
    INVOICES ||--o{ PAYMENTS : receives
    INVOICES ||--o{ AUDIT_LOG : traced_by

    EXPENSE_CATEGORIES ||--o{ EXPENSES : categorizes
    PROJECTS ||--o{ EXPENSES : allocates
    DEMANDS ||--o{ INVOICE_ITEMS : bills

    CLIENTS ||--o{ CLIENT_HEALTH_HISTORY : scored
    ORGANIZATIONS ||--o{ METRIC_SNAPSHOTS : aggregates
```

## 4. Relacionamentos e cardinalidades (detalhamento)

| Relação | Cardinalidade | Nullable | Regras |
|---|---|---|---|
| `organization → app_users` | 1:N | não | Usuário pertence a 1 organização (hoje só 1; suporta multi-tenant futuro) |
| `app_user → memberships` | 1:N | não | Um usuário pode ter papel diferente por organização/cliente |
| `client → client_contacts` | 1:N | não | ≥1 contato primário (`is_primary`) — regra de negócio: exatamente 1 primário |
| `client → contracts` | 1:N | não | 1 contrato pode ter várias faturas; 1 fatura pode pertencer a 1 contrato |
| `contract → contract_items` | 1:N | não | Itens = escopo contratado |
| `contract → contract_deliverables` | 1:N | não | Obrigações recorrentes → base do Kanban e do faturamento |
| `contract → onboarding_forms` | 1:N | sim | 1 form por contrato assinado; reenvio gera nova versão |
| `project → project_members` | N:N | — | Bridge com papel no projeto |
| `project → demands` | 1:N | sim | Demanda pode existir sem projeto (solicitação avulsa do portal) |
| `demand → demand_tasks` | 1:N | não | Tarefas são privadas do time, **não** visíveis ao cliente |
| `demand → demand_events` | 1:N | não | Histórico imutável de transições; alimenta o timeline do cliente |
| `demand → comments` | 1:N | não | Herdado `entity_type/entity_id`; `visibility` controla leitura |
| `demand → deliveries` | 1:N | não | 1 demanda pode gerar N entregas (ex.: 3 reels) |
| `delivery → content_item → content_versions` | 1:N | — | Versões numeradas; só `approved` libera ao cliente |
| `demand → file_links → files` | N:M | — | Polimórfico; `files.client_id` garante o filtro de isolamento |
| `contract → invoices` | 1:N | sim | Fatura avulsa (sem contrato) é permitida |
| `invoice → payments` | 1:N | — | Suporta pagamento parcial (status `parcial`) |
| `client → metric_snapshots` | 1:N | — | Via `scope_type='client', scope_id=client.id` |
| `user → ai_conversations → ai_messages` | 1:N | — | Conversa limitada ao usuário; escopo herdado na ferramenta |

**Relacionamentos polimórficos (decisão consciente):**
`comments`, `approvals`, `file_links`, `notifications`, `audit_log` usam `(entity_type, entity_id)`.
- **Prós:** uma tabela de comentários em vez de 6; notificações e auditoria reutilizáveis.
- **Contras:** sem FK para o pai → integridade garantida por *trigger* que valida a existência do pai; RLS fica mais difícil (precisa de função que resolva o pai).
- **Mitigação:** função `private.entity_parent_client(entity_type, entity_id) → uuid` que resolve o `client_id` do pai, usada por todas as policies dessas tabelas. Triggers de validação em INSERT.

---

## 5. Índices planejados

```sql
-- Composite com client_id na frente: casa com o padrão de query do RLS
CREATE INDEX demands_client_stage_idx    ON demands (client_id, stage_id) WHERE deleted_at IS NULL;
CREATE INDEX demands_assignee_stage_idx  ON demands (assignee_user_id, stage_id) WHERE deleted_at IS NULL;
CREATE INDEX demands_project_idx        ON demands (project_id);
CREATE INDEX demands_due_date_idx       ON demands (due_date) WHERE deleted_at IS NULL AND stage_id NOT IN (...);
CREATE INDEX demands_kanban_idx         ON demands (stage_id, position);
CREATE INDEX comments_entity_idx        ON comments (entity_type, entity_id, created_at);
CREATE INDEX comments_client_created_idx ON comments (client_id, created_at DESC);
CREATE INDEX files_client_kind_idx      ON files (client_id, kind, created_at DESC);
CREATE INDEX invoices_client_status_idx ON invoices (client_id, status, due_date);
CREATE INDEX invoices_overdue_idx       ON invoices (due_date) WHERE status IN ('emitida','parcial');
CREATE INDEX notifications_user_read_idx ON notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX lead_activities_lead_idx   ON lead_activities (lead_id, occurred_at DESC);
CREATE INDEX demand_events_demand_idx   ON demand_events (demand_id, created_at);
-- busca full-text
CREATE INDEX clients_search_idx ON clients USING gin (to_tsvector('portuguese', name || ' ' || coalesce(legal_name,'')));
CREATE INDEX files_search_idx   ON files   USING gin (to_tsvector('portuguese', name));
-- trigram para busca "tipo" (LIKE %termo%)
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX clients_name_trgm ON clients USING gin (name gin_trgm_ops);
```

Índices parciais (`WHERE deleted_at IS NULL`) mantêm a tabela índice enxuta no tamanho real do sistema.

---

## 6. Views e materializações (KPIs)

| View | Tipo | Conteúdo |
|---|---|---|
| `v_demand_pipeline` | View | Demandas agrupadas por stage, por cliente e por responsável |
| `v_client_financial` | View | Receita, custo, margem, LTV por cliente |
| `v_client_retention` | View | Mês de entrada, status atual, receita mensal, meses ativos |
| `v_ticket_medio` | View | Ticket médio por mês, por segmento, por origem |
| `v_revenue_cashflow` | View | Fluxo mensal (recebido × previsto) |
| `v_team_utilization` | Materializada | Carga por pessoa por semana |
| `v_client_health` | Materializada | Score + fatores que explicam a queda |
| `v_sla_compliance` | View | % de demandas entregues dentro do SLA |
| `v_content_performance` | View | Métricas de conteúdo consolidadas |

**Fórmulas (fixadas e versionadas —see decisão pendente D-P1):**

```
Receita recognized  = Σ payments.amount  (regime caixa)
Ticket médio        = Σ receita no período / nº de contratos novos no período
LTV                 = (receita média mensal do cliente × margem média %)
                      × nº de meses ativos médios  →  ou  receita total acumulada
Retenção (mensal)  = clientes ativos no fim do mês / clientes ativos no início do mês
Retenção (coorte)  = clientes da coorte ainda ativos após N meses / tamanho da coorte
Margem              = (receita − custos diretos atribuíveis) / receita
```

**Job:** `pg_cron` (ou Edge Function agendada) roda mensalmente e grava em `metric_snapshots`. O dashboard lê a tabela (rápido), não recalcula (consistente entre usuários).

---

## 7. Enums do Postgres

```sql
CREATE TYPE app_role AS ENUM ('owner','admin','editor','client');
CREATE TYPE user_status AS ENUM ('active','invited','suspended');
CREATE TYPE client_status AS ENUM ('prospect','active','onboarding','churned','inactive');
CREATE TYPE demand_type AS ENUM ('video','foto','post','carrossel','copy','arte','site','outro');
CREATE TYPE demand_priority AS ENUM ('baixa','media','alta','urgente');
CREATE TYPE demand_source AS ENUM ('portal','interno','email','formulario');
CREATE TYPE task_status AS ENUM ('todo','doing','review','done','blocked');
CREATE TYPE content_format AS ENUM ('reels','tiktok','instagram_post','story','youtube','carousel','copy','art');
CREATE TYPE contract_type AS ENUM ('retainer','project','licensing','media_buy');
CREATE TYPE billing_cycle AS ENUM ('monthly','quarterly','biannual','yearly','once');
CREATE TYPE invoice_status AS ENUM ('rascunho','emitida','vencida','paga','parcial','cancelada');
CREATE TYPE expense_status AS ENUM ('rascunho','pendente','paga','vencida','cancelada');
CREATE TYPE file_visibility AS ENUM ('internal','client');
CREATE TYPE comment_visibility AS ENUM ('internal','client');
CREATE TYPE approval_status AS ENUM ('pending','approved','rejected','cancelled');
```

Enum novo = migration `ADD VALUE`. Nunca remover valor em uso (quebra o banco).

---

## 8. Mapeamento módulo → tabelas

| Módulo | Tabelas principais (leitura) | Tabelas principais (escrita) |
|---|---|---|
| Dashboard | `v_*`, `metric_snapshots`, `demands`, `invoices` | — |
| CRM | `leads`, `pipeline_stages`, `lead_activities`, `lead_stage_history` | `leads`, `lead_activities` |
| Clientes | `clients`, `client_contacts`, `client_settings`, `v_client_financial` | `clients`, `client_contacts` |
| Contratos | `contracts`, `contract_items`, `contract_deliverables`, `contract_events` | `contracts`, `contract_items`, `contract_events` |
| Onboarding | `onboarding_templates`, `onboarding_forms`, `onboarding_responses`, `reference_cards` | `onboarding_templates`, `onboarding_forms`, `client_reference_selections` |
| Projetos | `projects`, `project_members`, `project_deliverables` | `projects`, `project_members` |
| Demandas | `demands`, `demand_tasks`, `demand_events`, `comments`, `approvals` | `demands`, `demand_tasks`, `demand_events`, `comments`, `approvals` |
| Kanban | `demands` (por stage/position) | `demands.stage_id`, `demands.position` |
| Calendário | `calendar_events` | `calendar_events` |
| Produção | `content_items`, `content_versions`, `deliveries`, `delivery_comments`, `content_metrics` | `content_items`, `content_versions`, `deliveries` |
| Arquivos | `files`, `file_folders`, `file_links` | `files`, `file_links` |
| Equipe | `team_members`, `time_entries`, `v_team_utilization` | `team_members`, `time_entries` |
| Financeiro | `invoices`, `invoice_items`, `payments`, `expenses`, `expense_categories`, `budgets` | `invoices`, `payments`, `expenses` |
| Indicadores | `metric_snapshots`, `v_*` | (job) |
| Notificações | `notifications`, `notification_preferences` | `notifications` |
| IA | `ai_conversations`, `ai_messages`, `ai_knowledge` | `ai_messages`, `ai_knowledge` |
| Configurações | `settings`, `permissions`, `role_permissions`, `custom_roles` | `settings`, `custom_roles` |

---

## 9. Retenção e LGPD

| Dado | Retenção |
|---|---|
| Logs de auditoria | 5 anos (não deletáveis pelo app) |
| Notificações | 1 ano |
| Eventos de demanda | Enquanto a demanda existir + 2 anos |
| Arquivos | Enquanto o cliente estiver ativo; lixeira 30 dias; purge 90 dias após exclusão do cliente |
| Conversas de IA | 1 ano ou a pedido do cliente |
| Dados de contato de clientes | Enquanto houver contrato + 5 anos (obrigação fiscal/legal) — decisão D-P5 |

Soft delete em `deleted_at` em toda entidade com dado financeiro ou contratual. Hard delete é feito por job de *purge* com criteria explícita, com registro no `audit_log`.
