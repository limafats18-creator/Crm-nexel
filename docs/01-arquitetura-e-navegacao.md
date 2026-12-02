# 01 — Arquitetura, Stack e Navegação

---

## 1. Stack tecnológica e justificativas

Cada tecnologia foi avaliada contra a necessidade concreta que ela serve no Nexel.

### 1.1 Next.js 15 (App Router)

**Necessidade que atende:** dois produtos na mesma codebase — o dashboard interno (denso, dados de escrita) e o portal do cliente (leve, mobile, público). Server Components entregam o portal sem expor regra de negócio no bundle; Server Actions evitam duplicar lógica de escrita entre API e componente.

**Por que e não outra coisa:**
- **Next.js vs Remix/React Router:** Next dá RSC, Server Actions, middleware de borda e *deploy* nativo na Vercel sem camada extra. O Remix ainda exigiria adapter de hosting e não tem Server Actions.
- **Next.js vs SPA (Vite + React Router):** o portal do cliente e relatórios compartilháveis por link (ex.: "ver entrega liberada") se beneficiam de SSR/ISR. SPA exigiria um backend separado — duplicaria oAuth e a serialização de permissões.
- **Next.js vs API-first (NestJS + SPA):** mais dois deploys, mais boilerplate de serialização, sem ganho prático para uma agência.

**Riscos:** dependência do modelo RSC para formulários complexos → mitigado com Server Actions + `useActionState` para o formulário de onboarding e o wizard de contrato.

### 1.2 React 19

**Necessidade:** biblioteca de componentes do design system Nexel; `useFormState`/`useActionState` para formulários progressivos; Server Components para composição de telas de dashboard sem *waterfall*.

**Por que:** pedido explícito no briefing eNecessário para o design system — a camada de componentes (cartões, tabelas, gráficos, filtros) é compartilhada entre os dois shells.

### 1.3 TypeScript (strict)

**Necessidade:** 19 módulos, ~55 tabelas, 4 papéis com escopos distintos. Erro de tipo em camada de dados é erro de vazamento de dados.

**Por que:** pedido explícito. Configuração: `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`. **Os tipos do banco serão gerados** do schema Postgres (via `supabase gen types`), não escritos à mão — assim o TypeScript e o DDL não divergem.

### 1.4 Tailwind CSS 4

**Necessidade:** identidade visual preto/branco/verde-limão precisa virar *tokens* semânticos (`--color-surface`, `--color-brand`), não classes literais, para que o tema e o modo escuro sejam uma troca de token e não um retrabalho.

**Por que:** pedido explícito. Configuração: CSS-first (`@theme`), sem config JS; tokens de marca centralizados; `@layer components` para primitivas (Card, Button, Table, Badge).

**Complemento:** Recharts (gráficos) e TanStack Table (tabelas com ordenação/filtro/paginação) — bibliotecas specializes, escolhidas em vez de construir do zero.

### 1.5 Supabase

Decisão central do projeto. Supabase = Postgres gerenciado + Auth + Storage + Realtime + Edge Functions, com **RLS (Row Level Security)**.

**Necessidade primária: "As permissões precisam ser protegidas no backend e no banco de dados."**
RLS é a *única* forma de o banco garantir isso sem confiar em código de aplicação. Uma policy errada no SQL é corrigível com uma migration; um filtro forgotten no `where` de uma query é um vazamento silencioso.

**Por que Supabase e não alternativas:**

| Alternativa | Por que não |
|---|---|
| Firebase/Firestore | Modelo de documento. A Nexel tem dados fortemente relacionais (demanda → tarefa → comentário → arquivo → aprovação → entrega → faturamento). Firestore exigiria desnormalizar e "emular" joins; e o modelo de segurança é por documento, sem SQL transacional. |
| Postgres gerenciado (RDS/Neon) + Auth separado | Precisaria de 3–4 serviços (Auth, Storage, Realtime, Edge) montados à mão. Mais superfície de operação, mais custo fixo, e sem a paridade RLS↔Auth↔Storage que Supabase dá nativamente. |
| Clerk + Postgres + S3 | Clerk resolve bem auth, mas a sessão e os claims ficam fora do banco → o RLS precisaria consultar uma API externa no *path* de cada query (latência) ou duplicar roles no Postgres (duas fontes de verdade). Supabase Auth grava o JWT com `role` e o Postgres valida via `auth.uid()`. |
| AWS (ECS/RDS/S3/Cognito) | Controle máximo, custo e complexidade de operação desproporcionais para uma agência. Recomendada apenas se houver exigência de deploy em nuvem própria. |
| Row Level Security em Postgres *self-hosted* | Mesma política, mas exige operar patching, backups e failover. Supabase dá isso gerenciado. |

**Por que este Postgres:** ACID, integridade referencial real, `jsonb` para payloads de formulário e métricas, views materializadas para KPIs, full-text search nativo, extensões (`pg_trgm`, `unaccent`, `pg_cron`) para busca e jobs recorrentes.

**Por que Realtime:** comentário e menção em tempo real na demanda, e presença/ordenação colaborativa no Kanban — sem polling.

**Por que Edge Functions:** jobs que não podem rodar no request (geração de faturas recorrentes, dispatch de notificações, gravação de métricas, integração de IA). Rodam em Deno, com o *service role* isolado do browser.

**Riscos:** vendor lock-in. Mitigação: o schema é Postgres puro (sem extension proprietária obrigatória), o DAL abstrai o acesso a dados, e a camada de IA usa a API da Anthropic (portável).

### 1.6 Supabase Auth

**Necessidade:** login de três públicos com regras distintas — time interno (e-mail + senha, 2FA obrigatório para sócios/admins), cliente (link mágico ou senha), e acesso a API.

**Configuração:** e-mail/senha para o time; **magic link** para o portal do cliente (reduz fricção e senha esquecida); OAuth (Google) opcional. JWT com `role` e `client_id`claims, validity curta (1 h) com refresh rotativo. Sessão em cookie `httpOnly` + `SameSite=Lax` via `@supabase/ssr`, com `@supabase/supabase-js` **apenas no servidor** para ações privileged.

### 1.7 Supabase Storage

**Necessidade:** arquivos de produção de vídeo, áudio, imagem, PDFs de contrato, material do cliente. Bucket privado + signed URLs com expiração curta, **RLS em `storage.objects`** para que o cliente só veja o próprio bucket prefixado.

**Detalhe crítico:** o *path* do objeto carrega o `client_id` (`{client_id}/{pasta}/{uuid}.{ext}`), e as policies extraem o `client_id` do path com `split_part`. Isso permite isolamento por path sem JOIN — e sobrevive à ausência do cliente na sessão.

### 1.8 GitHub + Vercel

- **GitHub:** repositório privado, branches `main` / `develop` / `feat/*`, PRs com revisão obrigatória, GitHub Actions para CI (lint, typecheck, testes unitários, testes de RLS em Postgres local, build).
- **Vercel:** produção e *preview* por PR. Preview por PR é o que torna a revisão de UI viável em 19 módulos. *Edge Middleware* da Vercel para o refresh de sessão antes do render.

**Decisão de CI:** Vercel faz o *deploy*; GitHub Actions faz a *verificação*. O CI bloqueia merge se lint/typecheck/testes falharem. Vercel não é o gate de qualidade — evita "deploy verde com teste vermelho".

---

## 2. Arquitetura de código

```
nexel-app/
├─ src/
│  ├─ app/                          # Next.js App Router
│  │  ├─ (auth)/                    # login, magic link, convite
│  │  ├─ (internal)/                # shell interno (sidebar, topbar)
│  │  │  ├─ dashboard/
│  │  │  ├─ crm/                    # pipeline, leads, atividades
│  │  │  ├─ clientes/               # cadastro, contatos, saúde
│  │  │  ├─ contratos/
│  │  │  ├─ projetos/
│  │  │  ├─ demandas/               # lista, detalhe, nova
│  │  │  ├─ kanban/
│  │  │  ├─ calendario/
│  │  │  ├─ producao/
│  │  │  ├─ arquivos/
│  │  │  ├─ equipe/
│  │  │  ├─ financeiro/
│  │  │  ├─ indicadores/
│  │  │  ├─ onboarding/             # Templates de onboarding (interno)
│  │  │  ├─ notificacoes/
│  │  │  ├─ assistente/
│  │  │  └─ configuracoes/
│  │  ├─ (portal)/                  # shell do cliente — layout próprio
│  │  │  ├─ onboarding/[token]/     # formulário público de onboarding
│  │  │  ├─ home/  demandas/  entregas/  arquivos/  perfil/
│  │  └─ api/                       # Route Handlers (webhooks, IA, exports)
│  ├─ components/
│  │  ├─ ui/                        # design system (Card, Table, Button…)
│  │  ├─ charts/                    # wrappers Recharts + tema
│  │  ├─ forms/                     # RHF + zod
│  │  └─ shell/                     # Sidebar, Topbar, CommandPalette
│  ├─ features/                     # UM diretório por módulo
│  │  ├─ demands/                   # components, hooks, server actions, schemas
│  │  ├─ clients/  contracts/  crm/  files/  finance/  kpi/  onboarding/ …
│  ├─ lib/
│  │  ├─ db/                        # DAL: repositórios, RLS-safe helpers
│  │  ├─ auth/                      # guards de sessão, papel, escopo
│  │  ├─ permissions/                # catálogo de permissões + checks
│  │  ├─ supabase/                  # clients: browser / server / admin
│  │  ├─ ai/                        # provider Anthropic, tools, RAG
│  │  ├─ notifications/             # templates, dispatcher
│  │  ├─ storage/                   # buckets, signed URLs, uploads
│  │  └─ utils/  validation/  formatting/
│  ├─ server/                       # server-only: jobs, webhooks, mail
│  └─ styles/
├─ supabase/
│  ├─ migrations/                   # SQL versionado (fonte do schema)
│  ├─ seeds/                        # dados de referência (papéis, stages)
│  ├─ tests/                        # pgTAP: policies de RLS
│  └─ functions/                    # Edge Functions (jobs, IA, dispatch)
├─ tests/
│  ├─ unit/  integration/  e2e/  fixtures/
├─ docs/                            # ← este conjunto
└─ .github/workflows/
```

**Regras estruturais (aplicadas por lint/architecture test):**
1. `src/lib/db/**` é a **única** camada que toca o Supabase. Nenhum componente faz query direta.
2. Todo acesso a dado de escrita passa por Server Action ou Route Handler — nunca direto de Server Component.
3. `import 'server-only'` obrigatório em qualquer módulo que importe o *service role*.
4. Todo `select`/`insert` declara colunas explicitamente (sem `select *`) — permite colunas sensíveis serem bloqueadas por review.
5. Nenhuma regra de permissão é duplicada: a definição canônica é `src/lib/permissions/catalog.ts`; o SQL consome a mesma lista (gerada por script).

---

## 3. Estrutura de navegação

### 3.1 Shell interno

```
┌────────────┬──────────────────────────────────────────────┐
│  SIDEBAR   │  TOPBAR: busca global · Command Palette (⌘K) │
│            │  notificações · ajuda · avatar                │
│  Dashboard │──────────────────────────────────────────────│
│            │                                              │
│  COMERCIAL │                                              │
│   CRM      │              CONTEÚDO                         │
│   Clientes │      (dashboard, tabelas, kanban, forms)      │
│   Contratos│                                              │
│  OPERAÇÃO  │                                              │
│   Projetos │                                              │
│   Demandas │                                              │
│   Kanban   │                                              │
│   Calendário│                                             │
│   Produção │                                              │
│   Arquivos │                                              │
│  PESSOAS   │                                              │
│   Equipe   │                                              │
│  FINANCEIRO│                                              │
│   Financeiro│                                             │
│   Indicadores│                                            │
│   Retenção/LTV│                                          │
│  SISTEMA   │                                              │
│   Notificações│                                           │
│   Assistente IA│                                         │
│   Configurações│                                          │
└────────────┴──────────────────────────────────────────────┘
```

Sidebar: colapsável (256 px → 72 px com ícones), estado persistido, item ativo com marcador **verde-limão** à esquerda. Em telas < 1024 px vira gaveta (drawer) acionada pelo topbar.

### 3.2 Shell do portal do cliente

Layout **completamente separado** — sem acesso a rotas internas, sem menu de CRM/financeiro.

```
┌──────────────────────────────┐
│  NEXEL  ·  Logo do cliente   │
├──────────────────────────────┤
│  Início                       │
│  Minhas solicitações   [+]   │
│  Entregas liberadas          │
│  Arquivos enviados            │
│  Onboarding                   │
│  Contrato                     │
├──────────────────────────────┤
│  Nome do usuário · Sair       │
└──────────────────────────────┘
```

Regras do shell do portal:
- Aplica-se a lista de permissões do papel `client`, que é um **subconjunto fechado** do catálogo interno.
- `+` (Nova solicitação) é a única ação primária, acessível também por FAB flutuante no mobile.
- **Nunca** exibe: valores, custos, margem, outros clientes, equipe interna, pipeline, comentários internos (marcados `visibility='internal'`).
- Rota de erro 403 → página "Sem permissão" genérica, sem revelar existência do recurso.

### 3.3 Mapeamento dos 19 módulos → rotas

| # | Módulo do briefing | Rota | Shell | Escopo de dados |
|---|---|---|---|---|
| 1 | Dashboard geral | `/dashboard` | interno | agregado interno; cliente vê versão própria em `/portal/home` |
| 2 | CRM e funil comercial | `/crm` | interno | `leads`, `pipeline_stages` |
| 3 | Gestão de clientes | `/clientes` | interno | `clients` + contatos + saúde |
| 4 | Gestão de projetos | `/projetos` | interno | `projects` + membros |
| 5 | Demandas e tarefas | `/demandas` | interno + portal | `demands` + tasks + comments |
| 6 | Kanban e calendário | `/kanban`, `/calendario` | interno | projeção de `demands`; `calendar_events` |
| 7 | Gestão de equipe | `/equipe` | interno | `team_members`, `time_entries` |
| 8 | Produção de conteúdo | `/producao` | interno | `content_pieces`, `content_versions`, `deliverables` |
| 9 | Central de arquivos | `/arquivos` | interno + portal | `files`, `file_links` |
| 10 | Portal do cliente | `/portal/*` | portal | filtrado por `client_id` |
| 11 | Formulário de onboarding | `/onboarding` (int.) e `/portal/onboarding/[token]` (pub.) | ambos | `onboarding_responses` |
| 12 | Contratos | `/contratos` | interno | `contracts`, `contract_items` |
| 13 | ERP e financeiro | `/financeiro` | interno | `invoices`, `expenses`, `payments` |
| 14 | Receitas e despesas | `/financeiro/receitas`, `/financeiro/despesas` | interno | `invoices`, `expenses` |
| 15 | Indicadores de desempenho | `/indicadores` | interno | views de performance |
| 16 | LTV, ticket médio e retenção | `/indicadores/retencao` | interno | views de LTV/ticket/retenção |
| 17 | Notificações | `/notificacoes` | ambos | `notifications` do usuário |
| 18 | Assistente de IA | `/assistente` | interno | `ai_conversations`, `ai_messages` |
| 19 | Configurações e permissões | `/configuracoes` | interno | `settings`, `roles`, `permissions` |

### 3.4 Módulos → navegação lateral (detalhe)

**Visão geral**
- Dashboard — KPIs do período, demandas por etapa, carga da equipe, receita realizada vs. prevista, alertas (SLA em risco, contratos a vencer, faturas vencidas).

**Comercial**
- **CRM** — pipeline em colunas (arraste = mudança de stage, com Permission auditado), tabela de leads, drawer de detalhe, linha do tempo de atividades, criação rápida, importação CSV.
- **Clientes** — lista com segmentação, ficha 360 (contratos, demandas, arquivos, onboarding, faturamento, LTV), contatos, saúde (score), histórico.
- **Contratos** — lista, editor de escopo/obrigações, itens e entregáveis, versões, assinatura (upload), gatilho de onboarding.

**Operação**
- **Projetos** — lista, detalhe, membros, entregáveis previstos x. realizados, linha do tempo.
- **Demandas** — lista com filtros salvos, detalhe em abas (Tarefas · Comentários · Arquivos · Aprovações · Histórico), criação/edição, @menções.
- **Kanban** — colunas = etapas do workflow; card = demanda (responsável, prazo, etiquetas, contador de anexos/tarefas); arrastar muda etapa → valida transição e permissões; filtro por responsável/cliente/prioridade.
- **Calendário** — mês/semana, eventos (gravação, edição, reunião, entrega, publicação), cor por tipo, sincronização com demanda, filtro por cliente.
- **Produção** — peças de conteúdo, versões, pipeline de aprovação, entregas liberadas ao cliente, registro de métricas.
- **Arquivos** — explorador em árvore, upload com arrastar-e-soltar, busca por nome/etiqueta, filtros, compartilhamento, lixeira.

**Pessoas**
- **Equipe** — membros, papel, alocação/carga, capacidade, horas apontadas, especialidades.

**Financeiro**
- **Financeiro** — visão consolidada: a receber, a pagar, vencido, fluxo de caixa, DRE simplificado.
- **Receitas / Despesas** — lançamentos, faturas, contratos recorrentes, categorias, anexos.
- **Indicadores** — performance por cliente, entrega vs. prazo, receita por cliente, capacidade utilized.
- **Retenção & LTV** — cohorts, LTV, ticket médio, retenção por período, churn.

**Sistema**
- **Notificações** — central, preferências por canal/tipo, marcações.
- **Assistente IA** — chat com contexto do workspace, ações executáveis, histórico por cliente.
- **Configurações** — etapas do workflow, papéis e permissões, buckets/limites, integrações, LGPD, templates de notificação, onboarding (templates de formulário).

### 3.5 Padrão de página (system)

```
PAGE_TEMPLATE = [PageHeader]  →  [Toolbar/Filters]  →  [Content]  →  [Drawer/Modal]
PageHeader  = título · breadcrumb · ações primárias · contextual
Toolbar     = busca · filtros (chips) · visões (tabela/kanban/calendário) · ordenação · exportar
Content     = DataTable | KanbanBoard | CalendarGrid | Form | DetailTabs
Drawer      = lateral direita (detalhe rápido, sem sair da lista)
```

Regras transversais:
- **Filtros** persistem por usuário (tabela `saved_views`) e por URL (compartilhável e sobrevive a refresh).
- **Ações destrutivas** (excluir, liberar entrega) exigem confirmação tipada.
- **Estados vazios** sempre com ação: "Nenhuma demanda. [Criar demanda]".
- **Carregamento**: skeleton por seção; nunca *spinner* de página inteira.
- **Teclado**: `⌘K` abre Command Palette (busca + navegação + ações); `/` foca a busca; `Esc` fecha overlays.

---

## 4. Design system — Nexel

**Paleta**
| Token | Valor | Uso |
|---|---|---|
| `--color-brand` | `#C6F432` (verde-limão) | ação primária, estado ativo, ênfase |
| `--color-brand-ink` | `#0A0A0A` | texto sobre brand |
| `--color-bg` | `#0B0B0C` | fundo app (escuro) |
| `--color-surface` | `#141416` | cartões, painéis |
| `--color-surface-2` | `#1C1C20` | hover, linhas alternadas |
| `--color-border` | `#26262B` | bordas |
| `--color-text` | `#F5F5F7` | texto primário |
| `--color-text-muted` | `#9A9AA3` | texto secundário |
| `--color-accent` | `--color-brand` | destaque único; secundárias usam dessaturação |
| `--color-danger / warning / success` | variantes compatíveis com o fundo escuro | status |

Escala neutra de 8 níveis (do quase-branco `#FAFAFA` ao `#0B0B0C`).

**Tipografia**
- Display/Títulos: `Sora` ou `Space Grotesk` — geométrica, distinto, "studio de produção".
- Corpo/UI: `Inter`.
- Mono/dados: `JetBrains Mono` (códigos, CNPJ, valores, logs).

**Motion:** 120–200 ms, `ease-out`; sem *motion* em listas longas; respeitar `prefers-reduced-motion`.

**Componentes obrigatórios:** Button (5 variantes), Input/Select/Textarea/Checkbox/Switch, Card, Table (denso + confortável), Badge/StatusPill, Tabs, Modal/Sheet, Drawer, Toast, Tooltip, CommandPalette, Stepper, KanbanCard, Timeline, ChartCard, EmptyState, Skeleton, DataGrid (filtro+ordenação+paginação).

**Regra de cor:** verde-limão é **escasso por design** — marca ação primária e estado ativo. Nunca como fundo大面积 de superfície, para não competir com o conteúdo. Em gráficos, é a cor primária da série; demais séries usam gradientes de ciano→azul→roxo (evita o "arco-íris").

**Responsividade**
| Breakpoint | Shell interno | Portal do cliente |
|---|---|---|
| < 640 px | menu em gaveta; tabelas→cards | mobile-first, FAB de nova solicitação |
| 640–1023 px | sidebar recolhida; 2 colunas | 2 colunas |
| ≥ 1024 px | sidebar fixa 256 px; grid de 12 | contêiner 1200 px, sidebar 240 px |
| ≥ 1536 px | contêiner fluido, grids de 4 | contêiner 1200 px |

---

## 5. Referência de organização (Orbit ERP + CRM)

Tradução dos padrões observados na referência:

| Padrão da referência | Tradução Nexel |
|---|---|
| Sidebar escura por grupos de seção | Idêntico — base já alinhada à referência |
| Dashboard com cards de KPI no topo | Card de KPI com variação vs. período anterior (delta obrigatório — número solto não informa) |
| Tabela com filtros chips no topo | Filtros chips + "salvar visão"; coluna de status como pill colorido |
| Kanban por pipeline | Kanban de demandas; pipeline comercial vira **fases** (etapas configuráveis) |
| Drawer lateral para detalhe rápido | Drawer para detalhe; página dedicada só para edição complexa |
| Command palette | ⌘K global: navegação + busca + ações |
| Gráficos com tooltip rico | Recharts + wrapper único de tema (fonte, grid, tooltip) |
| Menu contextual por linha | Ações em `...` por linha, com ações sensíveis condicionais à permissão |

---

## 6. Referências

- [02-permissoes.md](02-permissoes.md) — catálogo de permissões e RLS
- [03-modelo-de-dados.md](03-modelo-de-dados.md) — modelo relacional
