# 02 — Mapa de Permissões

> **Princípio:** a UI nunca é o controle de acesso. Toda linha gravada ou lida passa por (1) RLS do Postgres, (2) verificação no DAL/Server Action, (3) — por conveniência — a UI esconde o que o usuário não pode fazer.

---

## 1. Papéis

| Papel | Código | Quem é | Alcance |
|---|---|---|---|
| Sócio | `owner` | Donos da agência (múltiplos) | Organização inteira, sem restrições. Inclui financeiro, exclusão, papéis, IA. |
| Administrador técnico | `admin` | Operações/sistema | Configurações, usuários, integrações, buckets, templates. **Sem** acesso automático a dados financeiros do caixa (ver nota). |
| Editor | `editor` |(time interno de produção: vídeo, design, copy, estratégia) | **Escopo por atribuição**: demandas atribuídas a ele + demandas de projetos em que é membro + todo o material necessário (briefings, arquivos, comentários) dessas demandas. |
| Cliente | `client` | Contato do cliente com acesso ao portal | Exclusivamente o próprio `client_id`. |

### 1.1 Nota sobre `admin` × dados financeiros

O briefing diz que o "Administrador técnico" faz "gerenciamento de configurações e usuários". Para não criar um vazamento de dado sensível, o papel `admin` **não** recebe acesso a `invoices`, `payments`, `expenses` e `client_financials` por padrão. O caixa é dos sócios.

Se a agência quiser que o admin veja faturamento (ex.: para emitir NFS-e), isso será **uma permissão explícita e grantável por sócio**, não uma consequência do papel. → **Decisão pendente D-P4**.

### 1.2 Papéis customizados

Além dos 4 papéis base, o modelo permite criar papéis customizados com permissão "owner" (ex.: "Gerente Financeiro", "Coordenador de Conteúdo"). A interface de gestão de papéis só aparece para `owner`. Os 4 papéis base permanecem **sempre presentes e não editáveis** (exceto renomear rótulo).

---

## 2. Catálogo de permissões

Permissões são **strings** `módulo.recurso.ação`, verificadas por código. A lista canônica vive em `src/lib/permissions/catalog.ts` e é injetada no Postgres por migration gerada, garantindo paridade entre TS e SQL.

### 2.1 Ações padronizadas

| Ação | Significado |
|---|---|
| `read` | Ver listagem e detalhe |
| `create` | Criar registro |
| `update` | Alterar registro |
| `delete` | Excluir (soft delete quando aplicável) |
| `approve` | Aprovar/rejeitar etapa, entrega ou contrato |
| `release` | Liberar entrega/arquivo ao cliente |
| `assign` | Atribuir responsável |
| `manage` | Configuração do recurso (etapas, templates, buckets) |
| `export` | Exportar dados |
| `financial` | Ver valores/margens |

### 2.2 Catálogo (resumo)

```
crm.lead.read | create | update | delete | assign | export
crm.stage.manage

client.read | create | update | delete | export | financial

project.read | create | update | delete | assign | export

demand.read | create | update | delete | assign | approve | release | export
demand.comment.create | demand.mention.create

task.read | create | update | delete | assign

workflow.stage.manage
workflow.transition.execute

calendar.event.read | create | update | delete

production.piece.read | create | update | delete | approve | release
production.metric.read | update

file.read | create | update | delete | release | export

team.read | create | update | delete | manage
team.time.read | create

contract.read | create | update | delete | approve | export | financial

onboarding.template.manage
onboarding.response.read | create | update | approve

invoice.read | create | update | delete | export | financial
payment.read | create | update
expense.read | create | update | delete | export | financial

kpi.read | export
kpi.financial.read

notification.read | manage
assistant.use
settings.read | manage
settings.permissions.manage
audit.read
```

---

## 3. Matriz papel × módulo

**Legenda**
- ✅ = completo
- ◐ = parcial/limitado (detalhad below)
- 🔒 = leitura apenas
- 🚫 = sem acesso
- ⚙️ = configuração do módulo

| Módulo / Recurso | Sócio (`owner`) | Admin técnico (`admin`) | Editor (`editor`) | Cliente (`client`) |
|---|---|---|---|---|
| **Dashboard geral** | ✅ agregado total | ◐ agregado operacional (sem valores) | ◐ apenas suas demandas + carga própria | ◐ versão do portal (suas entregas, andamento) |
| **CRM / Funil** | ✅ | 🚫 | 🚫 | 🚫 |
| **Clientes** | ✅ + financeiro | ◐ dados cadastrais | ◐ **apenas clientes com demanda atribuída a ele** | ◐ apenas o próprio cadastro |
| **Projetos** | ✅ | ✅ listar | ◐ **apenas projetos onde é membro** | ◐ apenas projetos do próprio cliente |
| **Demandas** | ✅ todas | ◐ todas (suporte/admin, sem alterar?) | ◐ **apenas atribuídas + do projeto-membro** | ◐ **apenas as próprias solicitações** |
| ↳ tarefas | ✅ | ✅ | ◐ nas demandas visíveis | 🔒 |
| ↳ comentários | ✅ | ✅ | ◐ nas demandas visíveis | ◐ nas próprias, **só com `visibility='client'`** |
| ↳ @menções | ✅ | ✅ | ◐ | ◐ (menciona equipe interna) |
| ↳ aprovações | ✅ | ◐ | ◐ apenas se for aprovador designado | ✅ aprova a própria solicitação |
| ↳ liberar entrega | ✅ | 🚫 | ◐ apenas se `production.piece.release` e for etapa "edição concluída" | 🔒 (recebe, não libera) |
| **Kanban** | ✅ todos os clientes | ✅ | ◐ apenas cards visíveis (suas demandas) | 🔒 |
| **Calendário** | ✅ | ✅ | ◐ eventos de suas demandas | ◐ eventos marcados `client_visible` do próprio cliente |
| **Produção** | ✅ | ◐ leitura | ◐ peças das demandas atribuídas | 🔒 (vê só entregas liberadas) |
| ↳ métricas de conteúdo | ✅ | 🔒 | ◐ das suas peças | 🔒 |
| **Arquivos** | ✅ | ✅ | ◐ arquivos das demandas visíveis + biblioteca da equipe | ◐ **apenas arquivos vinculados ao próprio cliente** |
| **Equipe** | ✅ | ✅ | ◐ **autopróprio** (perfil, carga, horas) | 🔒 |
| **Contratos** | ✅ | ◐ leitura | 🔒 | ◐ **apenas o próprio contrato**, versão vigente, **sem valores** |
| **Onboarding** | ⚙️ templates + ✅ respostas | ⚙️ templates + ✅ respostas | ◐ respostas dos clientes em que atua | ✅ **o próprio formulário** (preencher/enviar) |
| **Financeiro / Receitas / Despesas** | ✅ + financeiro | ◐ apenas lançamento de despesa operacional (config. pendente) | 🚫 | 🔒 |
| **Indicadores (KPIs)** | ✅ | ◐ operacionais | ◐ próprios | 🔒 |
| **LTV / Ticket / Retenção** | ✅ + financeiro | 🔒 | 🔒 | 🔒 |
| **Notificações** | ✅ próprias | ✅ próprias | ✅ próprias | ✅ próprias |
| **Assistente IA** | ✅ | ✅ | ◐ limitado ao próprio escopo | ◐ limitado ao próprio cliente |
| **Configurações** | ⚙️ total | ⚙️ operacional (usuários, integrações, buckets, templates) | 🚫 (acesso a "minhas configurações" apenas) | ⚙️ apenas perfil e notificações próprias |
| **Auditoria / Logs** | ✅ | ✅ leitura | 🚫 | 🚫 |

---

## 4. Regras de escopo (as regras que implementam ◐)

### 4.1 Editor — escopo por atribuição

Um editor vê uma demanda `d` se **qualquer** das condições for verdadeira:
1. `d.assignee_id = auth.uid()` — está atribuída diretamente a ele;
2. `d` pertence a um projeto `p` onde `project_members(p, auth.uid())` existe;
3. `d.created_by = auth.uid()` — ele criou a demanda;
4. `d` tem comentário/arquivo de onde ele é participante (`d_participants`) — evita que um editor perca o histórico de uma demanda que ele já trabalhou e depois foi reatribuída.

Não vê: demandas de outros clientes, dados financeiros, outros clientes cadastrados, o pipeline comercial, contratos de outros clientes.

**Consequência de produto:** o Editor precisa de um filtro "Minhas demandas" como **visão padrão**, e a lista global só existe para `owner`/`admin`.

### 4.2 Cliente — escopo por `client_id`

Cliente vê apenas linhas onde `client_id = auth.uid() → client_contacts → clients.id`. Isso é garantido por:
- coluna `client_id` presente em **toda** tabela que o cliente pode tocar;
- RLS com `USING (client_id = current_client_id())`;
- `current_client_id()` = `SELECT client_id FROM memberships WHERE user_id = auth.uid() AND role = 'client' LIMIT 1`.

**Um usuário pode ser contato de mais de um cliente?** → Não no MVP (decisão D-P3). O modelo `client_contacts` permite, mas a sessão carrega um `client_id` principal; multi-acesso fica para depois.

### 4.3 Admin — sem dado financeiro por padrão

Implementado pela ausência da permissão `*.financial` e por policies que exigem papel específico para `invoices`, `payments`, `expenses`.

### 4.4 Sócio — acesso total, auditado

Toda ação de Socio em dados sensíveis gera registro em `audit_log`. O log não é editável nem deletável por ninguém (revoga própria).

---

## 5. Implementação em camadas

### 5.1 Camada 1 — RLS (Postgres) — **fonte da verdade**

```sql
-- Helpers (schema private, SECURITY DEFINER, STABLE)
private.current_user_id()   RETURNS uuid  -- auth.uid()
private.current_role()      RETURNS app_role
private.current_client_id() RETURNS uuid
private.is_internal()       RETURNS boolean
private.can_see_demand(uuid) RETURNS boolean

-- Padrão de policy (tabela demands)
ALTER TABLE demands ENABLE ROW LEVEL SECURITY;
ALTER TABLE demands FORCE ROW LEVEL SECURITY;   -- até o dono da tabela obedece

CREATE POLICY demands_select ON demands FOR SELECT
USING ( private.can_see_demand(id) );

CREATE POLICY demands_insert ON demands FOR INSERT
WITH CHECK ( private.current_role() IN ('owner','admin')
          OR ( private.current_role()='editor' AND project_id IN (
                 SELECT project_id FROM project_members WHERE user_id = private.current_user_id()) )
          OR ( private.current_role()='client' AND client_id = private.current_client_id() ) );

CREATE POLICY demands_update ON demands FOR UPDATE
USING ( ... )
WITH CHECK ( ... );   -- impede mover demanda para cliente que o usuário não enxerga
```

Regras que valem para todas as tabelas:
- `ENABLE ROW LEVEL SECURITY` em **todas** as tabelas, sem exceção (tabela sem policy = ninguém acessa).
- `FORCE ROW LEVEL SECURITY` nas tabelas sensíveis (evita que uma query com service role escape por engano — o service role é `BYPASSRLS`, então o DAL server-side **nunca** passa `client_id` do usuário por engano).
- `USING` para SELECT/UPDATE/DELETE; `WITH CHECK` para INSERT/UPDATE — o `WITH CHECK` é o que impede escrever em linha que você não enxerga.
- Tabelas de apoio sem dados de cliente (ex.: `countries`, `settings` globais) têm policy própria `USING (true)` ou `USING (is_internal())`.

**Detalhe crítico de segurança:** a tabela `memberships` e as funções `private.*` são `SECURITY DEFINER` **com `search_path` fixo** (`SET search_path = private, public`) e `REVOKE EXECUTE` do público — sem isso, um usuário poderia chamar a função com `search_path` manipulado. Documentado como regra de code review.

### 5.2 Camada 2 — DAL / Server Actions

- Todo acesso a dados passa por `src/lib/db/**`. Repositórios filtram por escopo **mesmo que a RLS já filtre** (defesa contra bug de policy).
- Funções de escrita recebem o `userId` da sessão (nunca do corpo da requisição).
- Server Actions revalidam permissão via `assertCan(userId, 'demand.update', demandId)` antes de executar.
- Queries com `service_role` só existem em `src/server/**` (jobs, webhooks, IA) e **nunca** recebem input do cliente sem sanitização.

### 5.3 Camada 3 — UI

- `usePermission('demand.update', demand)` — esconde/mostra botões.
- `PermissionGate` — render condicional.
- A UI **nunca** é a única barreira: remover a UI inteira com devtools não pode conceder acesso. Teste automatizado cobre isso (ver [06](06-testes-plano-e-riscos.md)).

---

## 6. Matriz de dados por papel (visão resumida)

```
                    owner    admin    editor        client
demands            CRUD      read     escopo(*)     CRUD própria (subconjunto)
comentários        CRUD      CRUD     escopo(*)     só visibility=client
arquivos           CRUD      CRUD     escopo(*)     só client_id próprio
clientes           CRUD      CRUD     só c/ demanda só o próprio
contratos          CRUD      read     —             próprio, sem valor
financeiro         CRUD      —        —             —
métricas/LTV       CRUD      —        —             —
config. papéis     CRUD      —        —             —
audit log          read      read     —             —
```
(*) escopo = atribuído + projetos-membro + participantes

---

## 7. Permissões dinâmicas (o que a RLS sozinha não resolve)

| Caso | Tratamento |
|---|---|
| Editor só pode liberar entrega se a etapa atual permitir | Coluna `workflow_stages.can_release` — validado na Server Action **e** na trigger de banco |
| Cliente não vê campos marcados `internal` | Colunas com prefixo `internal_` ficam em `REVOKE` de `SELECT` para papel `client` via view, ou a tabela usa view pública que expõe só colunas liberadas |
| Sócio pode ver tudo, inclusive deletado | `deleted_at IS NULL` só para não-`owner`; `owner` vê lixeira |
| Admin não vê financeiro | Permissão `financial` separada |
| Cliente não vê comentários internos | `visibility` no registro + policy `OR visibility='client'` para papel `client` |

**Views de segurança:** para tabelas com colunas sensíveis, o papel `client` **não recebe SELECT na tabela base** — recebe SELECT numa view `public.client_safe_demands` que expõe apenas colunas aprovadas e aplica `WHERE client_id = current_client_id()`. Isso é mais robusto que confiar em `column-level privilege` (que o Supabase expõe como GRANT por papel).

---

## 8. Permissões de IA (assistente)

O assistente executa **ferramentas** (tool-use) contra o banco. Cada ferramenta declara as permissões que exige e roda com o escopo do usuário que perguntou — nunca com `service_role`. Ferramentas sem equivalente em permissão são indisponíveis para o papel.

Ex.: a ferramenta `buscar_demandas` usa `private.can_see_demand` no SQL. O Editor não consegue fazer a IA "vazar" demanda de outro cliente porque a própria query é filtrada. Respostas da IA com conteúdo do cliente são registradas em `ai_messages` para rastreabilidade LGPD.

---

## 9. Revisão de permissão

Checklist aplicado em cada PR que toca autorização:
- [ ] Nova tabela → `ENABLE ROW LEVEL SECURITY` + policies de SELECT/INSERT/UPDATE/DELETE
- [ ] Nova coluna de dado de cliente → `client_id` presente ou FK lógica explícita
- [ ] Nova ação → adicionada ao catálogo TS **e** à tabela `permissions` (paridade verificada por CI)
- [ ] Novo endpoint → `assertCan` ou escopo explícito
- [ ] Nova view exposta a `client` → sem coluna interna
- [ ] Teste pgTAP correspondente adicionado
