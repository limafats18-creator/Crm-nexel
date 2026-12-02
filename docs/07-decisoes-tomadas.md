# 07 — Registro de Decisões (ADR)

Formato: ADR-001 … Cada decisão tem contexto, decisão, consequências e status. Decisões **tomadas** (aprovadas pelo usuário) versus **pendentes** (aguardando).

**Índice**
| ADR | Assunto | Status |
|---|---|---|
| [ADR-001](#adr-001--isolamento-de-dados-por-cliente) | Isolamento de dados por cliente | Tomada |
| [ADR-002](#adr-002--modelo-de-cobranca-hibrido) | Modelo de cobrança híbrido | Tomada (D-P1) |
| [ADR-003](#adr-003--onboarding-por-token-individual) | Onboarding por token individual | Tomada (D-P2) |
| [ADR-004](#adr-004--associacao-de-usuario-a-empresa-no-mvp) | Associação usuário ↔ empresa | Tomada (D-P3) |
| [ADR-005](#adr-005--permissao-financeira-concedida-por-socio) | Permissão financeira do administrador | Tomada (D-P4) |
| [ADR-006](#adr-006--politicas-de-retencao-por-categoria-de-dado) | Retenção por categoria de dado | Tomada (D-P5) |
| [ADR-007](#adr-007--stack-supabase-postgres-com-rls) | Stack Supabase/Postgres com RLS | Tomada |
| [ADR-008](#adr-008--kanban-como-projecao-de-demandas) | Kanban como projeção de demandas | Tomada |
| [ADR-009](#adr-009--stack-local-portatil-sem-docker) | Stack local portátil sem Docker | Tomada |
| [ADR-010](#adr-010--modelo-de-dados-multiempresa-por-membership) | Modelo multiempresa por membership | Tomada |

---

## ADR-001 — Isolamento de dados por cliente

**Status:** Tomada · **Data:** 2026-12-01

**Contexto.** Clientes não podem ver dados uns dos outros; editores não podem ver dados financeiros. O briefing exige proteção no backend e no banco.

**Decisão.** Toda tabela acessível ao cliente possui `client_id`. A autorização é garantida por **Row Level Security do Postgres** (fonte da verdade), reforçada por verificação no DAL/Server Action e, por conveniência, na UI. Resposta a recurso inacessível é **404** (não 403), para não servir de oráculo de existência.

**Consequências.**
- `FORCE ROW LEVEL SECURITY` em todas as tabelas sensíveis.
- Funções `private.*` com `search_path` fixo e `EXECUTE` restrito.
- Views de segurança (`client_safe_*`) para tabelas com colunas internas.
- pgTAP como gate de CI provando isolamento entre duas empresas × 4 papéis.

**Alternativas descartadas.** Filtragem apenas na aplicação (um `where` esquecido = vazamento). Multi-tenant por agência (não há caso de uso).

---

## ADR-002 — Modelo de cobrança híbrido

**Status:** Tomada (D-P1) · **Data:** 2026-12-01

**Contexto.** A Nexel precisa de recorrência previsível e de cobrança por produção extra.

**Decisão.** O contrato carrega **duas naturezas de cobrança**, combináveis:

1. **Mensalidade fixa** vinculada a um **escopo definido** (`contract_deliverables`: o quê, quanto, por ciclo).
2. **Cobrança adicional** por entregas e serviços excedentes, **desde que previamente aprovados** — ou seja, excedente só é faturável se houver aprovação registrada antes da execução/entrega.
3. **Contratos de projeto pontual** (`contract_type = 'project'`), com escopo fechado e valor total, sem recorrência.

**Modelagem.**
- `contracts`: `type` ∈ `retainer|project|licensing|media_buy`; `base_value` (mensalidade fixa); `billing_cycle`; `installments`.
- `contract_deliverables`: obrigações do escopo → base do controle de entrega do ciclo e do contador "7/8".
- `contract_items`: linha de escopo com `unit_price` (base do excedente).
- `invoices`: `is_recurring` (ciclo) × `invoice_items.demand_id` (excedente por entrega aprovada).
- **Excedente aprovado** → a linha de cobrança exige FK para uma demanda/entrega **com aprovação registrada** (`approvals.status = 'approved'`), validada por trigger no banco. Sem aprovação, a Server Action recusa e a trigger bloqueia a inserção.
- Contrato de projeto: `billing_cycle = 'once'`, `installments = 1`, escopo fechado; o job de recorrência não o toca.

**Consequências.**
- O job de recorrência é idempotente por `(contract_id, cycle_start)`.
- Margem por cliente exige separar "receita de base" (recorrente) de "receita excedente" — campo `invoice.source` ∈ `contract_cycle|excess|project|manual`.
- Aprovação passa a ter semântica **financeira**, não só editorial → a tabela `approvals` ganha `blocks_billing` (boolean) para distinguir "aprovação de entrega" de "aprovação de cobrança".

**Consequências de UI.** Na ficha do contrato: bloco "Escopo do ciclo", bloco "Excedentes", e no financeiro a distinção visual entre faturas de base e de excedente.

---

## ADR-003 — Onboarding por token individual

**Status:** Tomada (D-P2) · **Data:** 2026-12-01

**Contexto.** O cliente precisa preencher o formulário de onboarding sem fricção de cadastro.

**Decisão.** O formulário é acessado por **link individual com token seguro**, sem obrigatoriedade de criar senha.

Requisitos do token:
- **Secure**: gerado por `gen_random_bytes(32)` (256 bits), codificado em **base64url**, armazenado **apenas como hash SHA-256** no banco. O token em claro existe somente no link enviado e nunca é persistido.
- **Expiração**: validade padrão de **30 dias**, configurável por template (`expires_in_days`).
- **Revogação**: campo `revoked_at`; o cliente pode solicitar reenvio (gera token novo, invalida o anterior) e o sócio pode revogar manualmente.
- **Confirmação de e-mail**: o token só é enviado para o **e-mail cadastrado do contato**. Ao abrir, o cliente confirma o e-mail com um código de 6 dígitos enviado ao mesmo endereço (`email_verified_at` no registro do formulário). O preenchimento só é liberado **após a confirmação**.
- **Associação a conta existente**: se o e-mail do contato já tiver `app_users` (papel `client`), o sistema **associa** o formulário a essa conta — o cliente entra logado e o token serve apenas como fallback.

**Modelagem.**
- `onboarding_forms`: `token_hash text unique`, `token_expires_at`, `revoked_at`, `email_verified_at`, `verification_code_hash`, `verification_sent_at`, `verification_attempts`, `associated_user_id`.
- Um form por tentativa; reenvio cria nova linha e marca a anterior `superseded_at` (trilha auditável, sem apagar histórico).
- Abertura registra `opened_at` e `first_view_ip` (para detecção de abuso do link).

**Consequências.**
- Rate limit específico: 5 tentativas de código de verificação por hora por formulário; 10 envios de reenvio por hora por e-mail.
- O formulário público não exige sessão, mas **todo o conteúdo gravado é escopado ao `client_id`** do contrato que originou o formulário — o token só autoriza a *edição daquele form*, nunca leitura de outros dados.
- Confirmação de e-mail é pré-condição de `status = 'submitted'`.

---

## ADR-004 — Associação usuário ↔ empresa no MVP

**Status:** Tomada (D-P3) · **Data:** 2026-12-01

**Contexto.** Decidir se um login pode acessar empresas diferentes.

**Decisão.** **No MVP, um login cliente está associado a exatamente uma empresa.** Uma empresa pode ter vários usuários. A arquitetura **não** impede a extensão futura.

**Como a extensão fica possível sem reconstrução do banco:**
- `memberships` já é a tabela de vínculo `(user_id, organization_id, client_id, role)` com `UNIQUE (user_id, organization_id, client_id)`.
- A sessão carrega `client_id` **derivado da membership ativa** (`app_users.default_client_id` aponta para a membership preferida).
- O isolamento por `client_id` já está no schema de todas as tabelas.
- Para multiempresa futura: adicionar `client_ids: uuid[]` no JWT/sessão e trocar `current_client_id()` por `current_client_ids()`; as policies passam de `=` para `= ANY(...)`. Nenhuma migração de dados é necessária — apenas uma função nova e policies reescritas (migration aditiva).
- Testes de RLS já rodam com o cenário "2 empresas" — o mesmo teste passa a cobrir multiempresa quando a função for generalizeada.

**Consequências.**
- `client_contacts.app_user_id` é 1:1 com `app_users` no MVP, mas o schema não impõe unicidade — a extensão não quebra constraint.
- Documentado como **deferred**: `app_users.default_client_id` já criado agora para permitir a transição sem migration de dados.

---

## ADR-005 — Permissão financeira do administrador

**Status:** Tomada (D-P4) · **Data:** 2026-12-01

**Contexto.** O administrador técnico gerencia configurações e usuários; o caixa pertence aos sócios.

**Decisão.** O papel `admin` **não** possui, por padrão, qualquer permissão `*.financial` (faturas, pagamentos, despesas, LTV, DRE). Essa permissão pode ser **concedida exclusivamente por um sócio**, de forma explícita e registrada em `audit_log`.

**Não implementado operacionalmente no MVP.** Ou seja: o sistema de concessão existe no schema e na matriz, mas **não há tela para concedê-la** — o fluxo de concessão fica para uma fase posterior.

**Modelagem.**
- `role_permissions(role, permission_key, allowed)` — `admin` sem `financial` no seed.
- `custom_role_permissions` existe para o caso de um sócio criar um papel "Gerente Financeiro".
- Concessão puntual a um admin específico: `user_permission_overrides(user_id, permission_key, allowed, granted_by, granted_at, expires_at)` — tabela criada no MVP, sem UI. O `can()` na aplicação e o `private.has_permission()` no banco leem overrides **antes** do papel.

**Consequências.**
- Policy de `invoices` exige `private.has_permission('invoice.read')` **e** `private.has_permission('invoice.financial')` — o papel `admin` falha na segunda, garantindo o bloqueio mesmo que a primeira passe.
- O `admin` vê dados operacionais (cadastros, pipeline, demanda, arquivos, configuração) mas nenhum valor.

---

## ADR-006 — Políticas de retenção por categoria de dado

**Status:** Tomada (D-P5) · **Data:** 2026-12-01

**Contexto.** Não aplicar 5 anos indiscriminadamente. Documentos fiscais seguem prazo legal (a validar com a contabilidade); material de produção tem política própria.

**Decisão.** A retenção é **configurável por categoria de dado**, com políticas independentes, versionadas e alinhadas a contrato e LGPD.

**Matriz inicial (proposta, a validar com a contabilidade):**

| Categoria | Tabelas / artefatos | Retenção inicial | Fundamento | Ajustável |
|---|---|---|---|---|
| **Fiscal e contábil** | `invoices`, `invoice_items`, `payments`, `expenses`, `budgets`, NFs anexadas | **5 anos** (proposta) | Prazo legal — **validação pendente com a contabilidade** | Só após validação contábil |
| **Contratual** | `contracts`, `contract_items`, `contract_events`, PDFs assinados | Enquanto vigente + **5 anos** após o fim | Prazo legal/obrigação probatória | Sim |
| **Cadastro de cliente** | `clients`, `client_contacts`, `client_settings` | Enquanto houver relação + **5 anos** | Fiscal/legal | Sim |
| **Operacional (demandas)** | `demands`, `demand_tasks`, `demand_events`, `comments` | **2 anos** após o encerramento da demanda | Necessidade operacional | Sim |
| **Brutos de produção** | Arquivos em `production` | **90 dias** online → arquivado (frio) por **1 ano** | Custo de storage, valor de reprodutibilidade | Sim |
| **Entregas liberadas** | `deliverables` + arquivos | Vigência do contrato + **1 ano** | Prova de entrega | Sim |
| **Material do cliente** | `onboarding` + uploads do cliente | Vigência do contrato + **90 dias** | LGPD / dado do cliente | Sim |
| **Briefings e referências** | `onboarding_responses`, `client_reference_selections` | Vigência do contrato + **1 ano** | Uso em produção | Sim |
| **Lixeira** | `files.deleted_at` | **30 dias** até o purge | Recuperação | Sim |
| **Notificações** | `notifications` | **1 ano** | Ruído operacional | Sim |
| **Conversas de IA** | `ai_conversations`, `ai_messages` | **1 ano** | LGPD | Sim |
| **Auditoria** | `audit_log` | **5 anos**, append-only | Rastreabilidade/investigação | Não (por política) |
| **Métricas de conteúdo** | `content_metrics` | **3 anos** | Comparabilidade histórica | Sim |
| **Sessões/logins** | `login_events` | **1 ano** | Segurança | Sim |

**Implementação.**
- `settings` com chave `retention.policies` → `jsonb` no formato:
  `{ "categoria": { "dias": 90, "acao": "archive|purge|block", "aplicavel_a": ["tabelas"], "condicao": "..." } }`
- `retention_categories` table: `id, key, label, scope jsonb (tabelas/columns), retention_days, action, is_active, legal_basis, approved_by, approved_at`.
- Job `purge-expired` (Edge Function agendada) roda **diariamente**: varre por categoria, executa a ação, e grava o resultado em `audit_log` com a contagem afetada.
- **Nunca** o job apura dado com `legal_basis = 'fiscal'` sem `approved_by` preenchido — o sistema **impede** o purge de dado fiscal até a contabilidade aprovar formalmente. Isso transforma a validação pendente em um bloqueio técnico, não apenas em um lembrete.
- Toda mudança de política exige `owner` e gera `audit_log`.
- Botão "Exportar meus dados" e "Excluir meus dados" no portal, com a mesma lógica de exceção por categoria.

**Pendência que permanece aberta (não bloqueia a Fase 0).** Confirmar com a contabilidade: prazo fiscal aplicável (5 anos é a hipótese), se há obrigação de guardar anexos de NF junto da NF, e se o prazo se conta do exercício seguinte ou do vencimento.

---

## ADR-007 — Stack Supabase/Postgres com RLS

**Status:** Tomada · **Data:** 2026-12-01

**Contexto.** 19 módulos, 4 papéis, isolamento de dados por empresa e por papel.

**Decisão.** Supabase (Postgres + Auth + Storage + Realtime + Edge Functions) com **RLS como fonte da verdade** da autorização. Schema Postgres puro (sem extensão proprietária obrigatória), DAL abstraído para reduzir lock-in.

**Consequências.** Justificativas detalhadas em [01 §1](01-arquitetura-e-navegacao.md). Alternativas avaliadas e rejeitadas: Firebase, Postgres gerenciado + Auth separado, Clerk + S3, AWS.

---

## ADR-008 — Kanban como projeção de demandas

**Status:** Tomada · **Data:** 2026-12-01

**Contexto.** O briefing lista "Kanban e calendário" como módulo separado de "Demandas e tarefas".

**Decisão.** O Kanban é uma **projeção** da tabela `demands` por `stage_id` + `position` (decimal fracionário). Não existe tabela Kanban.

**Consequências.** Sem estado duplicado; mover um card = mover uma demanda, validando a matriz de transições `workflow_transitions`. Concorrência resolvida com update otimista (`expected_position`) + Realtime.

---

## ADR-009 — Stack local portátil sem Docker

**Status:** Tomada · **Data:** 2026-12-01

**Contexto.** A máquina de desenvolvimento **não possui Docker, WSL2, nem privilégios de administrador**, e o `supabase start` (Supabase CLI) exige Docker. O usuário pediu uma fundação **realmente funcional**, com testes reais de isolamento — o que exige um Postgres de verdade com RLS ligado.

**Decisão.** Montar um **stack Supabase-local equivalente**, sem Docker, com componentes oficiais executados nativamente:

| Serviço | Binário | Origem |
|---|---|---|
| Postgres 17 | `postgres.exe` / `initdb.exe` | Binários oficiais EDB (portable, sem instalador) |
| PostgREST 16 | `postgrest.exe` | Release oficial do projeto |
| Auth (GoTrue) | compilado do fonte com Go portátil | `supabase/auth` (mesmo código do Supabase) |
| Storage (storage-api) | compilado do fonte com Rust portátil | `supabase/storage` (mesmo código do Supabase) |
| CLI Supabase | `supabase.exe` | Release oficial (usado apenas para migrations/seed; `supabase start` fica indisponível sem Docker) |

**Consequências.**
- As **migrations** são SQL padrão (`supabase/migrations/*.sql`), executáveis tanto por `supabase db push` (produção) quanto por `psql` (local) — **mesmo caminho de código nos dois ambientes**.
- Os testes de RLS rodam contra o **Postgres real** com RLS ligado, provando o isolamento de verdade.
- `supabase/config.toml` é mantido para que o ambiente Docker (quando disponível em CI ou na máquina do usuário) suba idêntico.
- Os **serviços compilados localmente** (GoTrue, storage-api) rodam **somente em desenvolvimento**; em produção, usa-se o Supabase gerenciado.
- Limitação aceita: sem o container, `supabase start` não funciona — documentado em `docs/08-ambiente-de-desenvolvimento.md` com o procedimento alternativo.

---

## ADR-010 — Modelo multiempresa por membership

**Status:** Tomada · **Data:** 2026-12-01

**Contexto.** Decisão D-P3 (um login por empresa no MVP) exige que o schema já nasça capable de multiempresa futura.

**Decisão.** O vínculo usuário↔empresa↔papel vive em `memberships`, e `clients` é uma **empresa** (organização-cliente), não a própria agência. A agência é a `organization` dona das entidades.

**Modelagem.**
- `organizations` = a Nexel (agência).
- `clients` = **empresa cliente** de quem compra o serviço.
- `client_contacts` = **pessoas** que pertencem a uma empresa cliente.
- `app_users` = **contas de login** (staff da agência ou contatos de empresa cliente).
- `memberships` = vínculo: `app_users` ↔ `client` (papel `client`) ou ↔ `organization` (papéis `owner|admin|editor`).

**Consequências.**
- "Empresa cliente" e "usuário" são entidades distintas → multiempresa futura é uma mudança de *associação*, não de *schema*.
- Todo dado operacional carrega `client_id` (empresa) — a política de isolamento é uniforme.
- `client_contacts.app_user_id` permite N contatos → 1 conta (e futuramente 1 conta → N contatos).

---

## Decisões pendentes (revisão)

As decisões **D-P6 a D-P15** continuam pendentes e estão listadas em [06 §6.2](06-testes-plano-e-riscos.md). As **D-P1 a D-P5 foram resolvidas** e agora têm ADR próprio (ADR-002 a ADR-006).
