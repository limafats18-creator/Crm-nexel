# 06 — Testes, Plano por Fases, Riscos, Suposições e Decisões Pendentes

---

## 1. Estratégia de testes

### 1.1 Pirâmide

```
        /\        E2E (Playwright)         ~40 cenários críticos
       /  \       jornada por papel
      /----\      Smoke de cada PR
     /      \     Integração (Vitest + Postgres real)   ~200 casos
    /--------\    DAL, Server Actions, RLS, jobs
   /          \   Unit (Vitest)                        ~400 casos
  /____________\  regras puras: permissões, fórmulas, workflow
```

### 1.2 Camadas e responsabilidades

| Camada | Ferramenta | Onde roda | O que cobre |
|---|---|---|---|
| **Unit** | Vitest | CI, < 2 min | Regras puras: `can()`, matriz de transições de etapa, cálculo de LTV/ticket/retenção, SLA, validações Zod, formatação (moeda, data, duração) |
| **Integração — banco** | Vitest + Postgres local (Supabase CLI), **RLS ligado** | CI | Repositórios do DAL, Server Actions, migrations, triggers, jobs de recorrência, RLS |
| **Integração — Storage** | Vitest + Storage local | CI | Upload, signed URL, visibilidade, purge |
| **E2E** | Playwright | CI (preview) | Journeys por papel |
| **Regressão de segurança** | pgTAP | CI, **gate bloqueante** | Isolamento entre clientes e entre papéis |
| **Visual** | Playwright screenshots + Storybook | CI (diff, não bloqueante no MVP) | Regressão de layout |
| **Carga** | k6 (k6 Cloud ou CI noturno) | Noturno | Portal do cliente, listagens, dashboard, IA |
| **Acessibilidade** | axe-core (Playwright) | CI | WCAG 2.2 AA nas telas principais |

### 1.3 Matriz de cobertura por papel — cenários E2E obrigatórios

| # | Cenário | Papel | Critério de sucesso |
|---|---|---|---|
| E1 | Cliente cria demanda no portal | client | Demanda nasce em `Solicitação`, visível para o editor, cliente **não** vê outras demandas |
| E2 | Editor atribuído vê a demanda | editor | Visível no Kanban e na lista "Minhas demandas"; editor **não** vê demanda de outro cliente |
| E3 | Editor **não** atribuído não vê | editor | Busca retorna vazio; URL direto → 404 |
| E4 | Ciclo completo da demanda | editor→owner→client | 7 etapas, transição inválida bloqueada, notificação disparada |
| E5 | Aprovação de entrega pelo cliente | client | Vídeo visível, feedback com timecode, aprovação liberada, editor notificado |
| E6 | **Não** vazamento de comentário interno | client | Comentário `internal` não aparece no portal |
| E7 | Fatura visível só ao sócio | owner/admin/client | Admin sem permissão financeira recebe 404; sócio vê o valor |
| E8 | Contrato assinado gera onboarding | owner | Formulário criado com token; link funciona sem login |
| E9 | Kanban: arrastar card valida transição | editor | Transição proibida é rejeitada com mensagem; evento gravado |
| E10 | Upload: cliente envia arquivo | client | Arquivo aparece na demanda; **não** em outro cliente |
| E11 | Admin técnico: cria usuário e configura papel | admin | Usuário criado; papel aplicado ao banco de imediatamente |
| E12 | IA: editor pergunta sobre demanda alheia | editor | IA não retorna o conteúdo (escopo herdado da RLS) |

**Regra de CI:** E1–E12 são **gate bloqueante**. Regressão em E1, E3, E6, E7 (isolamento) bloqueia merge.

### 1.4 Testes de RLS (pgTAP) — o núcleo da segurança

Para cada tabela "sensível", um teste que prova o isolamento. Exemplo:

```sql
BEGIN;
  -- A = cliente do cliente A; B = cliente do cliente B; E = editor; O = owner
  SET LOCAL role authenticated;
  SET LOCAL request.jwt.claims = '{"sub":"<uuid-A>"}';

  SELECT is_empty(
    (SELECT id FROM demands WHERE client_id = '<uuid-B>'),
    'cliente A não enxerga demandas do cliente B'
  );

  SELECT throws_ok(
    $$ INSERT INTO demands (client_id, title, ...) VALUES ('<uuid-B>', 'x', ...) $$,
    'insufficient_privilege',
    'cliente A não consegue inserir demanda para o cliente B'
  );

  -- UPDATE não pode mover linha para cliente inacessível
  SELECT throws_ok(
    $$ UPDATE demands SET client_id='<uuid-B>' WHERE id='<uuid-A-d>' $$,
    'insufficient_privilege', ...
  );
END;
```

Matriz de cobertura de RLS: `demands`, `demand_tasks`, `comments`, `files`, `file_links`, `deliveries`, `contracts`, `invoices`, `onboarding_forms`, `client_contacts`, `notifications`.

### 1.5 Fixtures e dados de teste

- **Factories** (Faker) determinísticas com `seed` fixa → falha reproduzível.
- **Dois clientes sentinel**: "Cliente Alfa" e "Cliente Beta", com demandas, contratos e faturas idênticas em forma — base de todos os testes de isolamento.
- **Nunca** dados fictícios em produção. Todo ambiente não-produtivo usa seed; a produção é sempre seed mínimo (papéis, estágios, buckets) e nada mais.
- O seed de desenvolvimento é explicitamente marcado e reversível (`supabase db reset`).

### 1.6 CI/CD

```yaml
# .github/workflows/ci.yml (esqueleto)
on: [pull_request, push]

jobs:
  quality:            # lint + typecheck + unit  (~3 min)
  db-migrate:         # supabase db reset + migrations + seed  (~2 min)
  rls:                # pgTAP  (gate bloqueante)  (~2 min)
  integration:        # DAL + Server Actions  (~4 min)
  build:              # next build  (~5 min)
  e2e:                # Playwright contra preview Vercel  (~8 min)
  visual-diff:        # não bloqueante
  nightly:
    - k6 (carga)
    - verificação de backup
```

**Quality gates:** cobertura mínima de 80 % nas regras de negócio (permissões, workflow, financeiro, KPI) — enforced no CI; lint sem warnings; `tsc --noEmit` estrito; migrations aplicam do zero sem erro.

### 1.7 Definição de "pronto"

Uma feature só entra em produção se:
1. Migration revisada e testada;
2. Testes unitários + integração + E2E do cenário passando;
3. RLS testado para toda tabela nova (checklist de [02 §9](02-permissoes.md));
4. Estados de carga, vazio, erro e permissão implementados;
5. Acessibilidade aa11y verificada;
6. Textos em pt-BR revisados (sem placeholder em produção);
7. **Documentação da feature atualizada** (este conjunto).

---

## 2. Plano de desenvolvimento por fases

Estimativa em **sprints de 2 semanas**, com 1 dev. Sequências dentro da fase podem ser paralelas. O total não é uma promessa — é uma referência para dimensionar a fila.

### Fase 0 — Fundação (2 sprints)
**Objetivo:** base técnica rodando, com auth e autorização de verdade.

| Entrega | Critério de aceite |
|---|---|
| Repositório, GitHub, CI, branch protection | CI verde no primeiro commit |
| Design system (tokens + ~30 componentes) | Storybook com 30 componentes |
| Supabase: projeto, migrations, seeds, RLS base, `private.*` helpers | `supabase db reset` reproduz o banco do zero |
| Auth: e-mail/senha, magic link, sessão via cookie, 2FA (TOTP) | Login/logout/refresh funcionando |
| Middleware de sessão + guard de rota por papel | Rota protegida redireciona; papel não autorizado → 403 |
| Layout base: shell interno (sidebar, topbar, ⌘K) + shell do portal | Navegação real, sem tela falsa |
| Catálogo de permissões + `role_permissions` + script de paridade TS↔SQL | Script falha o CI se houver divergência |
| Testes pgTAP do esqueleto (2 clientes × 4 papéis) | Isolamento provado |

**Pré-requisito do usuário:** instalar Node 20, Git, Docker/Supabase CLI; criar projeto Supabase, repositório GitHub e conta Vercel.

### Fase 1 — Cadastros base (2 sprints)
| Entrega | Critério |
|---|---|
| Usuários: convidar, editar, suspender, trocar papel | Suspensão tem efeito em ≤ 1 req (papel no banco) |
| Clientes: CRUD, contatos, logo, segmentação, ficha 360 | Busca e filtros funcionam |
| Configurações: estágios do workflow + matriz de transições | Trocar transição reflete no Kanban |
| Contratos: CRUD, itens, entregáveis, minuta em PDF | PDF gerado e salvo no bucket |
| Contrato assinado → evento + `contract_events` | Assinatura dispara o gatilho |
| Onboarding: template (editor de seções/campos) + criação de form | Formulário público renderiza a partir do template |

### Fase 2 — Operação: demandas, workflow, kanban, calendário, arquivos (3 sprints)
| Entrega | Critério |
|---|---|
| Demandas: CRUD, detalhe em abas, filtros salvos | Filtro sobrevive a refresh (URL) |
| Tarefas, dependências, comentários, @menções | Menção gera notificação |
| Timeline de eventos (append-only) | Histórico completo e inspecionável |
| Kanban com drag-and-drop, validação de transição, Realtime | Concorrência resolvida sem corromper posição |
| Calendário (mês/semana) com eventos automáticos da demanda | Prazo da demanda aparece no calendário |
| Central de arquivos: árvore, upload, busca, lixeira, versionamento | Upload de 1 GB funciona; RLS por path provado |
| Portal do cliente v1: home, solicitações, timeline | Cliente vê **só** o próprio (E1, E3, E6 verdes) |

### Fase 3 — Produção e aprovação (2 sprints)
| Entrega | Critério |
|---|---|
| Peças de conteúdo, versões, estados | Versionamento imutável |
| Entregas: revisão interna → revisão do cliente → aprovação/rejeição | Feedback com timecode funciona |
| Aprovação gera evento e notificação | E5 verde |
| Liberação de arquivos para o cliente | Cliente acessa o que foi liberado, e nada mais |
| Controle de obrigações do contrato (entregáveis do ciclo) | Contador "7/8" na ficha do cliente |

### Fase 4 — CRM (1,5 sprints)
| Entrega | Critério |
|---|---|
| Pipeline configurável, Kanban de leads, drag com história | Movimentação auditada |
| Atividades, próximas ações, alertas de follow-up | Lead sem ação há N dias notifica |
| Conversão lead → cliente → onboarding | Fluxo contínuo, sem duplicar dados |
| Importação CSV de leads | 1.000 leads importados em < 30 s |

### Fase 5 — Financeiro / ERP (2,5 sprints)
| Entrega | Critério |
|---|---|
| Contratos → faturas recorrentes (job idempotente) | Reexecutar o job não duplica fatura |
| Faturas, itens, pagamentos, parciais | Status coerente com `amount_paid` |
| Despesas: categorias, fixas, variáveis, recorrentes, anexos | Alertas de vencimento |
| Dashboard financeiro: a receber, a pagar, DRE, fluxo de caixa | Números batem com a contabilidade manual (conferência em teste) |
| Custo por demanda/projeto → margem | Fechamento do mês fecha com 0 divergência no teste |

### Fase 6 — Indicadores, LTV, ticket, retenção (2 sprints)
| Entrega | Critério |
|---|---|
| Job mensal de snapshots | Idempotente e reprodutível |
| Dashboard de KPIs com definições visíveis | Todo KPI mostra fórmula e fonte |
| Retenção por coorte, churn, MRR | Coorte de teste com resultado correto e auditado |
| LTV, ticket médio, margem por cliente | Fórmulas versionadas e documentadas |
| Score de saúde do cliente com fatores | Peso editável em Configurações |

### Fase 7 — Notificações e IA (2 sprints)
| Entrega | Critério |
|---|---|
| Central de notificações + preferências | Respeita preferências por canal/tipo |
| Dispatcher e-mail (fila + retry) | Falha de e-mail não trava a transação |
| WhatsApp (se a decisão D-P7 for positiva) | Opt-in e opt-out funcionando |
| Assistente IA: chat, escopo, ferramentas | E12 verde — editor não extrai dado de fora do escopo |
| Sugestão de próxima ação e geração de roteiro | Saída rastreada em `ai_messages` |

### Fase 8 — Endurecimento e lançamento (1,5 sprints)
| Entrega | Critério |
|---|---|
| Acessibilidade aa11y em todas as telas | axe sem violações críticas |
| Performance: Core Web Vitals nas telas-chave | LCP < 2,5 s em 4G |
| Observabilidade: logs, tracing de erros, alertas | Alerta de erro chega no canal do time |
| Backup e restauração testados | RTO < 4 h demonstrado |
| Runbook de incidentes e de go-live | Documento revisado |
| Migração dos dados atuais (se houver) | Script de importação + conferência |

**Total estimado:** 18,5 sprints ≈ **9 a 10 meses** com 1 dev, ou **4,5 a 5 meses** com 2 devs. A ordem de fases é ajustável: CRM (Fase 4) e Financeiro (Fase 5) são os candidatos naturais a paralelismo, porque tocam em cadastros que já existirão.

---

## 3. Riscos técnicos

| # | Risco | Prob. | Impacto | Mitigação | Dono |
|---|---|---|---|---|---|
| R1 | **Vazamento de dados entre clientes** (RLS mal escrita) | Média | **Crítico** | 3 camadas de defesa + pgTAP como gate de CI + revisão de PR obrigatória para policy + teste manual por papel antes do go-live | Tech lead |
| R2 | Complexidade do escopo do Editor (atribuição + projeto + participante) gerar regras confusas | Alta | Alto | Uma única função `can_see_demand()` documentada e testada; UI sempre em "Minhas demandas" por padrão | Tech lead |
| R3 | Volume de 19 módulos → atraso e sistema superficial | Alta | Alto | Fases com escopo fechado; "profundidade antes de abrangência"; nenhum módulo entra sem o mínimo funcional real | PM |
| R4 | Upload de vídeo grande inviável no browser | Média | Alto | TUS/multipart + upload direto no Storage; alternativa: link para provedor externo (D-P10) | Dev |
| R5 | Polimorfismo (`entity_type/entity_id`) quebrar integridade ou RLS | Média | Alto | Função `entity_parent_client()` + triggers de validação + testes pgTAP por tabela | Dev |
| R6 | Performance do RLS degrada com volume | Média | Médio | Índices compostos com `client_id` na frente; funções `STABLE`; `EXPLAIN` no CI sobre dados de seed em escala | Dev |
| R7 | Custo de Storage/egress com vídeo | Média | Médio | Previews de baixa resolução; signed URL curta; lifecycle para mover brutos para "frio" após 90 dias (D-P11) | Ops |
| R8 | Custo/latência da IA | Alta | Médio | Limite por conversa, cache de contexto, modelo pequeno para tarefas simples | Dev |
| R9 | Vazamento de dados do cliente via IA (prompt injection) | Baixa | **Crítico** | Dados como entrada delimitada, ferramentas com escopo RLS, sem escrita sem confirmação | Tech lead |
| R10 | Dependência de fornecedor único (Supabase) | Média | Médio | Schema Postgres puro; DAL abstraído; API da IA portátil | Tech lead |
| R11 | Concorrência no Kanban corromper ordenação | Média | Médio | Posição fracionária + update otimista + Realtime | Dev |
| R12 | Job de recorrência duplicar faturas | Baixa | Alto | Chave idempotente `(contract_id, cycle)` + teste de reexecução | Dev |
| R13 | Escopo do cliente growing beyond original rules | Alta | Médio | Registro de decisões pendentes; revisão trimestral do backlog | PM |
| R14 | Migração de dados atuais inconsistente | Média | Médio | Inventário antes da Fase 8; script idempotente; conferência por amostragem | Dev |
| R15 | Falta de definição de regras de negócio → retrabalho | **Alta** | Alto | Registro explícito de suposições e decisões pendentes (seção 5); validação com o usuário antes de cada fase | PM |
| R16 | Equipe sem familiaridade com RLS | Média | Alto | ADR (Architecture Decision Record) + pairing no setup das policies + trilha de training interna | Tech lead |
| R17 | Custo de infra da Vercel/Supabase escalando | Baixa | Médio | Monitoramento de uso; alertas de custo; plano dimensionado por fases | Ops |

---

## 4. Conflitos entre módulos

### 4.1 Resolvidos (decisão de arquitetura)
Ver a tabela completa em [04 §18](04-fluxos.md). Resumo: Kanban = projeção de demandas; stage e aprovação de entrega são estados independentes; o escopo do Editor é por atribuição; o contrato é a fonte do escopo e do faturamento; o onboarding orienta e não bloqueia; notificações são consumidor de eventos, não produtor de estado; jobs recorrentes são idempotentes.

### 4.2 Em aberto (requerem regra do negócio)
| Conflito | Pergunta a responder |
|---|---|
| Geração automática de demandas por obrigação contratual | A agência quer o sistema criando as demandas do mês automaticamente ou só controlando a quantidade? |
| Tarefas visíveis ao cliente | O cliente deve ver as subtarefas como checklist de acompanhamento? |
| Kanban do cliente | O cliente deve ter um Kanban próprio ou timeline? |
| Escopo do Editor | Editor vê demandas do cliente onde ele não está atribuído? (atribuição estrita x "meus clientes") |
| Valor no contrato do cliente | O cliente vê o valor do contrato no portal? (decisão de negócio + LGPD) |
| Ciclo de faturamento vs. entrega | Fatura por ciclo fechado, por entrega aprovada ou por medição? |
| Score de saúde do cliente | Pesos e gatilhos — quem define e o que dispara alerta? |

---

## 5. Suposições registradas

Estas são **suposições**, não regras confirmadas. Cada uma precisa de validação.

### 5.1 Negócio
| # | Suposição | Impacto se errada |
|---|---|---|
| S1 | A Nexel é **single-tenant** (uma agência, N clientes) | Se houver outras agências, muda todo o modelo de `organization_id` e as policies |
| S2 | Moeda **BRL** e fuso **America/Sao_Paulo** | Formatação e cortes de relatório |
| S3 | O cliente vê **no máximo 1 cliente** (1 conta por empresa) | Se um mesmo login acessar vários clientes, muda a sessão e a função `current_client_id()` |
| S4 | O modelo de receita predominante é **contrato retainer mensal** | Define a faturação recorrente |
| S5 | A agência **presta serviço** (não revenda produto físico) | Dispensa estoque e ficha de produto |
| S6 | **Não há** folha de pagamento completa; custo de equipe entra como despesa/custo-hora | Se houver, é um módulo novo (ERP) |
| S7 | O **kanban** é do time interno; o cliente acompanha por timeline | Se o cliente precisar de kanban, é tela nova |
| S8 | O **onboarding não bloqueia** a produção | Se bloquear, muda o workflow da demanda |
| S9 | Tarefas internas **não** são visíveis ao cliente | Se forem, muda a policy de `demand_tasks` |
| S10 | Aprovação do cliente é **um** aprovador (contato primário) | Vários aprovadores → tabela de aprovadores |
| S11 | Não há **múltiplas moedas** | Se houver, `currency` por transação + taxas |
| S12 | A agência aceita **upload direto** de material pelo cliente | Se não, o fluxo de envio de material é por link externo |

### 5.2 Técnicas
| # | Suposição | Impacto se errada |
|---|---|---|
| S13 | Supabase Postgres suporta o volume esperado (dezenas de milhares de demandas/ano) | Se não, particionamento de `demand_events` |
| S14 | Planos do Supabase/Vercel atendem ao uso (Storage de vídeo é o ponto crítico) | Pode exigir storage externo ou CDN |
| S15 | Existe **GitHub** disponível e conta Vercel para deploy | Bloqueia Fase 0 |
| S16 | Docker (ou Supabase CLI com container) disponível para CI local de RLS | Sem isso, os testes pgTAP rodam contra um Postgres gerenciado de teste (mais lento, mais caro) |
| S17 | A equipe usa **WhatsApp** como canal principal (e-mail como secundário) | Define investimento em integração |
| S18 | O sistema rodará com **um único idioma** (pt-BR) | Multi-idioma → i18n desde o início |
| S19 | **Rastreamento de métricas** de social é manual/importado no MVP | Integração com APIs de plataformas → módulo e credenciais |
| S20 | O assistente de IA usará **API da Anthropic** em regime servidor | Alternativa self-hosted muda o custo e a implantação |

### 5.3 Dados
| # | Suposição | Impacto se errada |
|---|---|---|
| S21 | Não há dado legado a migrar, ou ele é pequeno (cadastros básicos) | Se houver sistema anterior, é um projeto à parte |
| S22 | Não há informação sensível de terceiros (dados de employees/pacientes de clientes) | Se houver, exige segregação e política específica de LGPD |

---

## 6. Decisões pendentes

**B = bloqueante** (precisa de resposta antes da fase indicada).

### 6.1 Bloqueantes

| # | Decisão | Alternativas | Recomendação | Bloqueia |
|---|---|---|---|---|
| **D-P1** | **Modelo de cobrança**: retainer mensal fixo, por entrega, ou híbrido (base + excedente)? | (a) retainer fixo; (b) por entrega/entregável; (c) base mensal + excedente | **(c) híbrido** — cobre operação de conteúdo (base) e picos de demanda (excedente) | Fase 1 (contratos) e 5 (financeiro) |
| **D-P2** | Onboarding exige login do cliente ou link público por token? | (a) token público; (b) login obrigatório; (c) token que exige login se o contato já tiver conta | **(c)** — melhor UX e segurança sem obrigar cadastro | Fase 1 (onboarding) |
| **D-P3** | Um usuário pode acessar **vários** clientes? | (a) não (MVP); (b) sim, multi-acesso | **(a) no MVP**; o modelo já suporta (b) sem refatoração | Fase 1 (usuários) |
| **D-P4** | Administrador técnico tem acesso a valores financeiros? | (a) não (padrão); (b) sim, com permissão grantável | **(a) por padrão**, (b) como permissão explícita concedida pelo sócio | Fase 1 (papéis) |
| **D-P5** | Retenção de dados de cliente após o fim do contrato | (a) 5 anos (fiscal); (b) imediato após lixeira | **(a) mínimo de 5 anos para dados fiscais/contratuais**; purge do restante | Fase 8 (LGPD) |

### 6.2 Importantes (não bloqueiam a Fase 0)

| # | Decisão | Alternativas | Recomendação |
|---|---|---|---|
| D-P6 | Registrar **CAC** (custo de aquisição)? | (a) sim, campo no lead; (b) não | **(a)** — sem CAC não há LTV/CAC, e o par é o indicador que o sócio vai perguntar |
| D-P7 | Canal de notificação: **WhatsApp**? | (a) só e-mail + in-app; (b) e-mail + WhatsApp; (c) in-app apenas | **(b)**, com opt-in — é o canal que a agência já usa |
| D-P8 | Dados de **imagem/voz** de pessoas do cliente (autorização de imagem) | (a) módulo de consentimento; (b) cláusula no contrato; (c) nada no MVP | **(c) no MVP** + (b) como recomendação contratual — (a) é escopo grande |
| D-P9 | Provedor e política de dados da IA | (a) API Anthropic; (b) self-hosted; (c) sem IA | **(a)**, com DPA e retenção zero no provedor |
| D-P10 | Vídeo grande: upload direto ou link de provedor externo? | (a) upload direto (TUS); (b) link externo (Drive/Frame.io) | **(a) até 1 GB; (b) acima disso** — evita custo de egress |
| D-P11 | Política de retenção de **arquivos brutos** de produção | (a) manter para sempre; (b) arquivar após 90 dias; (c) apagar após 90 dias | **(b) arquivar** — o bruto é re-necessário, mas não precisa ficar no bucket quente |
| D-P12 | **Assinatura** de contrato: eletrônica ou upload de PDF assinado? | (a) e-signature (DocuSign/BetterSign); (b) upload manual do PDF assinado | **(b) no MVP** — menos dependência e suficiente para a operação |
| D-P13 | Integração com **Google Calendar** | (a) não no MVP; (b) leitura; (c) leitura+escrita | **(a) no MVP**; o modelo já tem `external_ref` |
| D-P14 | Métricas de redes sociais: **manuais** ou **API**? | (a) manual; (b) API (Meta/TikTok) | **(a) no MVP**; (b) só com token de Business e aprovação das plataformas |
| D-P15 | Geração automática de demandas por obrigação contratual | (a) não; (b) sim | **(a) no MVP** — o cliente ainda quer revisar antes de a demanda nascer |

### 6.3 Perguntas em aberto (não bloqueiam, pedem resposta para o backlog)

1. Quantas etapas o workflow padrão deve ter? (MVP: 7, como no briefing — configurável depois)
2. Existe SLA por tipo de demanda? (ex.: reels = 5 dias úteis)
3. O cliente pode cancelar/pausar uma demanda? (o modelo já tem `is_paused`)
4. A agência precisa de **faturas** formais (NFS-e) ou basta o controle interno? (se NFS-e, é integração externa)
5. Quantos usuários/clientes se estima nos primeiros 12 meses? (dimensiona Supabase/Vercel)
6. O "Assistente IA" deve poder **executar** ações (criar demanda, agendar reunião) ou só responder? (recomendado: sim, com confirmação)
7. Existe alguma integração com o sistema atual da agência (Sheets, Trello, Notion)?

---

## 7. Critérios de aceitação do documento

A arquitetura está pronta para aprovação quando:
- [x] Stack justificada por necessidade
- [x] Navegação e os 19 módulos mapeados
- [x] Mapa de permissões por papel × módulo
- [x] Modelo relacional com cardinalidades e índices
- [x] Fluxos módulo a módulo
- [x] Estratégia de autenticação e segurança em 3 camadas
- [x] Estrutura de armazenamento de arquivos
- [x] Estratégia de testes com gate de segurança
- [x] Plano por fases com critérios de aceite
- [x] Riscos, conflitos, suposições e decisões pendentes registrados
- [ ] **Aprovação do usuário** e resolução das decisões D-P1..D-P5

---

## 8. Índice de documentos

| Documento | Conteúdo |
|---|---|
| [ARQUITETURA.md](../ARQUITETURA.md) | Índice, resumo executivo, decisões estruturais, estado do repositório |
| [01-arquitetura-e-navegacao.md](01-arquitetura-e-navegacao.md) | Stack justificada, arquitetura de código, navegação, 19 módulos, design system |
| [02-permissoes.md](02-permissoes.md) | Papéis, catálogo de permissões, matriz, escopo do Editor, RLS |
| [03-modelo-de-dados.md](03-modelo-de-dados.md) | ~55 tabelas, ER, cardinalidades, índices, views, enums |
| [04-fluxos.md](04-fluxos.md) | Fluxos módulo a módulo, conflitos entre módulos |
| [05-seguranca-e-arquivos.md](05-seguranca-e-arquivos.md) | Auth, segurança, RLS detalhado, storage, LGPD |
| [06-testes-plano-e-riscos.md](06-testes-plano-e-riscos.md) | Este documento |
