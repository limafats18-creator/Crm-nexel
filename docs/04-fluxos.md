# 04 — Fluxos de Funcionamento

Fluxo por módulo, do gatilho ao efeito colateral. Onde houver suposição de regra de negócio não confirmada, ela está marcada **(SUP)**.

---

## 0. Fluxo mestre da agência

```
LEADS ──► CLIENTES ──► CONTRATO ──► ONBOARDING ──► PROJETO ──► DEMANDAS ──► PRODUÇÃO
  │          │            │            │             │           │            │
  │          │            │            │             │           │            └─► ENTREGA
  │          │            │            │             │           │                  │
  │          │            │            │             │           └─► APROVAÇÃO ──────┘
  │          │            │            │             │
  │          │            │            │             └─► FATURAMENTO ──► INDICADORES
  │          │            │            └─► BRIEFING (respostas viram referência de produção)
  │          └─► SAÚDE DO CLIENTE (score) ──► RETENÇÃO / CHURN
  └─► ATIVIDADES (follow-up)
```

Este é o encadeamento que o sistema precisa sustentar de ponta a ponta. Cada seta é uma transição de estado persistida e auditável.

---

## 1. CRM e funil comercial

**Fluxo de um lead**
1. Lead é criado (manual, import CSV, ou formulário público — **SUP**: não definimos se haverá captação pública no MVP).
2. Recebe `stage` inicial (pipeline_stages com `is_initial`), `owner` (responsável) e `temperature`.
3. Atividades são registradas: `call`, `email`, `meeting`, `whatsapp`, `note`. Atividade com `due_at` gera notificação + tarefa na visão "Ações do dia".
4. Mudança de estágio no Kanban → grava em `lead_stage_history` e dispara **automação**:
   - estágio "Proposta enviada" → cria tarefa "Enviar contrato";
   - estágio "Ganho" → exige campo `converted_client_id` → cria `client` (status `prospect`) + `client_contact` (a partir dos dados do lead) → **dispara criação de `onboarding_form`** (se o tipo de contrato exigir onboarding) → notifica o owner.
5. Lead marcado "Perdido" → exige `lost_reason` → registro para análise de causa.

**Regras**
- Pipeline configurável: estágios ordenáveis, com probabilidade e cor. **Não há** número fixo de etapas.
- Um lead só pode ser convertido uma vez (`converted_client_id` é único na prática — CHECK).
- E-mail do contato do lead não pode duplicar um `client` já existente (alerta, não bloqueio).

---

## 2. Clientes

**Fluxo de cadastro**
1. Criado a partir da conversão de lead, ou manualmente (parceiro que veio por indicação).
2. Dados cadastrais + contato principal (obrigatório) + logo (upload).
3. Status: `prospect` → (contrato assinado) `active` → (onboarding concluído) `onboarding` → `active`.
   **Fluxo de status real**: `prospect` → `active` → `onboarding` → `active` → `churned`/`inactive`.
   **(SUP)** a ordem entre "active" e "onboarding" precisa de confirmação: hoje assumimos que a assinatura do contrato move para `onboarding` e a aprovação do formulário move para `active`.
4. **Saúde do cliente** — score 0–100 recalculado mensalmente pelo job, com fatores:
   - atraso de entregas (peso alto);
   - valor faturado vs. contratado;
   - uso do portal (solicitações abertas, tempo de resposta do cliente);
   - prazo de resposta do cliente às aprovações;
   - número de solicitações rejeitadas/estouradas.
   O score **não** é exibido ao cliente e não é regra de negócio fechada — **(SUP)** os pesos são editáveis em Configurações.

---

## 3. Contratos

**Fluxo**
1. Editor de contrato: dados básicos + escopo (`contract_items`) + obrigações recorrentes (`contract_deliverables`).
2. Geração de PDF (a partir do modelo — **(SUP)** processo de aprovação jurídica interna e quem assina).
3. Envio ao cliente: assinatura eletrônica ou upload do PDF assinado → `status = 'signed'`, `signed_at`, `signed_by_*`, `signature_file_id`.
4. **`signed` → `active`** dispara, em transação:
   - criação de `onboarding_form` a partir do template ativo (com token único) e envio do link ao contato primário;
   - criação de `contract_event` (`signed`);
   - criação do **primeiro ciclo de obrigações** (opcional) e da fatura recorrente, se houver;
   - notificação ao owner e aos sócios.
5. Renovação: 30 dias antes do `end_date` (ou `renewal_notice_days`), o job cria a tarefa "Renovar contrato" e notifica. `renewal_type = 'auto'` renova automaticamente e gera novo contrato (sucede o anterior, não duplica valores).

**Contrapartida no banco:** contrato é a fonte da verdade do que a agência entrega por ciclo. O Kanban pode ser populado automaticamente a partir de `contract_deliverables` (ciclo mensal → cria demandas). **(SUP)** confirmar se a agência quer geração automática de demandas por obrigação contratual ou apenas o controle de volume — mudança de escopo relevante.

---

## 4. Onboarding do cliente

**Fluxo**
1. Contrato assinado → `onboarding_form` criado (status `pending`) → link público `/portal/onboarding/[token]` enviado ao cliente.
2. Cliente abre o link (sem login obrigatório — token de uso único, com validade de 30 dias e registro de `opened_at`). **Decisão D-P2**: exigir login ou não.
3. Formulário renderizado a partir de `template.fields` (JSON), organizado em seções:
   - **Negócio**: nome fantasia, segmento, produto/serviço, ticket médio, diferenciais;
   - **Posicionamento**: como a marca se apresenta, tom de voz, valores;
   - **Objetivos**: metas do período, KPIs de referência;
   - **Público**: faixa etária, perfil, dores, canais onde estão;
   - **Identidade visual**: cores (seletor), tipografia, logo, manual de marca;
   - **Referências de conteúdo**: seleção por cartões (imagem/vídeo) da biblioteca `reference_cards` **+** upload de referências próprias.
4. Salvamento incremental: cada `onboarding_responses` gravado conforme o usuário responde (evita perda em sessão longa). Rascunho recuperável por token.
5. Envio → `status = 'submitted'`, `submitted_at`, snapshot em `answers` jsonb, e `answers` consolidados.
6. **Aprovação interna** → `status = 'approved'`; o documento fica vinculado ao `client_id` e visível aos profissionais autorizados (time do projeto).
7. Aprovação dispara criação do **projeto inicial** (se não existir) e da **fase de briefing** na demanda — **(SUP)** confirmar se o onboarding gera projeto automaticamente.

**Cartões de referência**
- Biblioteca curada pela Nexel: `reference_cards` com imagem e/ou vídeo, tags, categoria.
- O cliente marca até N referências (N configurável no template — **(SUP)**).
- O cliente pode enviar referência própria → vira `files` no bucket de onboarding, com `client_id` do próprio cliente.
- Tudo é versionado: a resposta guarda os `reference_card_id` (chosen da Nexel) e `file_id` (upload do cliente), para que a referência não quebre se a biblioteca for editada depois.

---

## 5. Projetos

**Fluxo**
1. Projeto criado a partir de um cliente (manual, ou automático pós-onboarding).
2. Definidos: gestor, membros (com papel no projeto), período, orçamento.
3. Demandas são criadas dentro do projeto; o **escopo do Editor** nasce daqui (membro do projeto vê as demandas do projeto — ver [02 §4.1](02-permissoes.md)).
4. `project_deliverables` conecta a obrigação contratual à demanda concreta — permite "entregável previsto × realizado".
5. Encerramento: `done` → guarda o histórico; o projeto continua visível nos relatórios.

---

## 6. Demandas e tarefas — o coração do sistema

**Fluxo de criação**
- **Pelo portal do cliente**: cliente escolhe tipo, título, descrição, anexa arquivos, define prioridade, e opcionalmente o "prazo desejado". Nasce `demand` com `source='portal'`, `stage` inicial, `client_id` do cliente, `requester_contact_id`.
- **Pelo interno**: editor/sócio cria demanda para um cliente/projeto, com `source='interno'`.

**Fluxo de trabalho**
```
Solicitação ──► Planejamento ──► Produção ──► Edição ──► Revisão interna ──► Aprovação do cliente ──► Conclusão
```
(estágios default do `workflow_stages`, todos configuráveis; `workflow_transitions` define o que é válido)

- Transição de estágio valida: **permissão** (quem pode mover), **transição permitida** (matriz), **precondições** (ex.: "Revisão interna → Aprovação do cliente" exige ≥1 versão de conteúdo e todos os arquivos anexados).
- Cada transição grava `demand_events` (de/para, autor, nota, payload). O cliente vê a versão com `visibility='client'`.
- Mover para etapa com `requires_approval = true` → cria `approvals` para o `reviewer_user_id` (ou para o contato do cliente, se a etapa for de aprovação do cliente).
- Bloqueio (`blocks_client = true`) → o cliente vê "em produção" mas sem expor o material interno.

**Tarefas**
- Quebram a demanda. Estados: `todo → doing → review → done` (+ `blocked`).
- Tarefas **não** aparecem no portal do cliente (decisão de escopo; **(SUP)** — confirmar: talvez o cliente queira ver subtarefas como checklist?).
- `estimated_hours` vs `actual_hours` alimentam margem e capacidade.

**Comentários e @menções**
- `comments` aceita `entity_type` = demanda/tarefa/arquivo/contrato/cliente.
- `visibility='internal'` → visível só ao time. `visibility='client'` → visível ao cliente do `client_id`.
- `@menção` cria linha em `mentions` → notificação in-app + e-mail (preferência do usuário).
- Threading por `parent_id` (1 nível de reply aninhado no MVP).

**Aprovação**
- Fluxo: entrega gerada → `deliveries.status = 'client_review'` + `client_visible = true` → cliente comenta (com `timecode_seconds` opcional) → aprova (`approvals.status='approved'`) ou rejeita com motivo → status volta para `changes_requested` na versão.

**Registro de alteração** — `demand_events` e `audit_log` guardam: quem, quando, o quê. Uma demanda tem um histórico completo e inspecionável.

---

## 7. Kanban

- **Colunas** = `workflow_stages` (ordenadas por `position`).
- **Card** = demanda. Mostra: título, cliente, responsável, prioridade (cor), prazo (vermelho se estourado), etiquetas, contadores (tarefas pendentes, anexos, comentários não lidos), avatar do solicitante.
- **Arrastar e soltar** → Server Action `moveDemand(demandId, toStage, position)`:
  1. valida permissão (`demand.update` + escopo);
  2. valida transição na matriz;
  3. valida precondições da etapa;
  4. atualiza `stage_id` e `position` (posição fracionária evita reescrever todos os cards);
  5. grava `demand_events`;
  6. notifica responsável, menções e o cliente (se a mudança for visível).
- **Concorrência:** update otimista com `expected_position`; se mudou, o cliente refaz o fetch. Realtime do Supabase sincroniza outros usuários no mesmo board.
- **Filtros** por cliente, responsável, prioridade, tipo, etiquetas, prazo — persistidos por URL.
- **Visualização por cliente:** o Kanban do time mostra todos os clientes; o Kanban por cliente é só um filtro. O **cliente não tem Kanban** — vê o status da própria solicitação em formato de timeline (decisão de escopo; **(SUP)** — o briefing lista Kanban como módulo geral).

---

## 8. Calendário

- Fontes de evento: (a) demanda com prazo → evento automático "Prazo — {demanda}"; (b) eventos manuais: gravação, edição, reunião, publicação, entrega.
- `calendar_events` com `type`, `start_at`, `end_at`, `assignee`, `client_visible`, `color`.
- Modos: mês / semana / dia / lista.
- Eventos de cliente são os marcados `client_visible` (ex.: "Reunião de aprovação", "Entrega programada").
- **Integração com agenda externa (Google Calendar)**: **não** no MVP — **(SUP)** confirmar. Arquitetura já deixa `external_ref` para sincronização futura.

---

## 9. Produção de conteúdo

**Fluxo de uma peça**
1. `content_items` criada a partir da demanda (tipo = formato).
2. Roteiro: campo `script` + histórico em `content_versions`.
3. Gravação → upload do bruto (`files`, bucket de produção, `visibility='internal'`).
4. Edição → nova `content_version` com arquivo e status `draft`.
5. Revisão interna → `status='in_review'` → `approvals` para o revisor → `approved` ou `changes_requested` (com nota).
6. Entrega → `deliveries` criada com `client_visible = true` e status `client_review` → cliente acessa no portal.
7. Feedback do cliente → `delivery_comments` (com `timecode_seconds`).
8. Publicação → `published`, com `publish_date`; `content_metrics` recebe os números.
9. Métricas consolidadas em `content_metrics` (por peça/plataforma/período) → alimentam Indicadores e o briefing do próximo ciclo.

**Ciclo de entrega:** `contract_deliverables` define quantidade por ciclo → o sistema sugere as demandas do mês → o time executa → a entrega liberada consome a obrigação. Contador "entregáveis do ciclo: 7/8" visível na ficha do cliente.

---

## 10. Central de arquivos

- Árvore por cliente e por naturezas (Vídeos, Imagens, Documentos, Contratos, Financeiro, Onboarding).
- Upload: arrastar-e-soltar, multipart, barra de progresso, retomada em falha. **Limite por tipo e tamanho** — configurável.
- Busca por nome (full-text + trigram) e filtro por tipo/data/cliente.
- **Compartilhamento:** um arquivo ganha `visibility='client'` e passa a ser visível no portal do cliente correspondente.
- **Versionamento:** reenvio do mesmo nome cria `file_versions` (mesmo `file_id`, novo `storage_path`).
- **Lixeira:** soft delete (`deleted_at`), restauração por 30 dias, purge depois.
- Vídeo pesado: preview no browser via Streaming do Supabase; download por signed URL temporária (5 min).
- Anexos a demandas/entregas via `file_links` (N:M) — o mesmo arquivo pode estar em várias demandas sem duplicar o binário.

---

## 11. Portal do cliente

**Fluxo**
1. Convite: o owner cria/convida o contato do cliente → `app_users` com `role='client'` + `membership` com `client_id` → e-mail com magic link.
2. O cliente entra no `/portal` e vê **apenas** o próprio `client_id`.
3. Home: "Acompanhe suas solicitações", "Próximas entregas", "Materiais que você enviou", "Pendências de aprovação".
4. **Nova solicitação**: wizard de 3 passos (tipo + descrição → anexos → prazo desejado e prioridade) → cria `demand` → notifica o time.
5. **Acompanhar**: timeline de status (de `demand_events` com `visibility='client'`), comentários (cliente só vê os `client`), anexos liberados.
6. **Aprovar entrega**: ver o vídeo, comentar com marcação de tempo, aprovar ou rejeitar com motivo.
7. **Enviar material**: upload direto para o bucket do cliente (sem passar por demande específica) — aparece em "Materiais enviados".
8. **Onboarding**: preencher o formulário pelo link ou dentro do portal (se o token foi enviado para usuário logado).
9. **Contrato**: ver minuta/versão vigente e assinado. **Nunca** valores, nunca outros clientes, nunca a equipe.

**Regra de ouro:** o portal nunca consulta uma tabela sem `client_id` na clause; o RLS é a rede, mas o DAL também filtra.

---

## 12. Equipe

- Cadastro de membro: `app_users` (papel) + `team_members` (função, departamento, especialidades, capacidade semanal, custo/hora).
- **Carga (utilização):** soma de `actual_hours` das tarefas/demandas na semana ÷ capacidade semanal → barra na visão de equipe e no topo do Kanban.
- **Alocação:** um editor pode estar em vários projetos; a capacidade é o limite global.
- **Apontamento de horas:** `time_entries` manual ou integrado a task. Alimenta margem e custo real da demanda.
- **Ausências/ferias:** `team_availability` — indisponibilidade não é demanda, então o modelo é "disponibilidade semanal + exceções" (**(SUP)** confirmar se precisa de gestão de férias/ausências形式 — o MVP cobre apenas capacidade semanal).

---

## 13. Financeiro

**Receitas**
- Origem 1: **fatura recorrente** gerada pelo job a partir de `contracts` (ciclo mensal → `invoices` com `is_recurring`). O job é idempotente (chave `contract_id + cycle` evita duplicata).
- Origem 2: **fatura avulsa** (projeto pontual).
- Origem 3: **fatura por entrega** — `invoice_items` vinculados a `demand_id` (ponto de venda por produção avulsa). **(SUP)** qual modelo de cobrança domina — ver D-P1.
- Pagamento parcial → `payments`複数 + `amount_paid`; status `parcial` → `paga`.

**Despesas**
- Fixas (aluguel, ferramentas, softwares) e variáveis (freelancers, equipamentos, mídia).
- Despesa recorrente gera lançamentos mensais pelo job.
- Despesa **direta** vinculada a `project_id`/`demand_id`/`client_id` → entra no custo da produção → na margem do cliente.
- Anexo de comprovante (nota fiscal) em `files`.

**ERP — visão consolidada**
- DRE simplificado: receita − despesa = resultado, por mês.
- Fluxo de caixa: previsto (a receber) × realizado (pago).
- Contas a pagar com alerta de vencimento.

---

## 14. Indicadores, LTV, ticket e retenção

- **Job mensal** (`pg_cron` / Edge Function agendada) recalcula e grava em `metric_snapshots`.
- Indicadores calculados:
  - **Operação:** demandas abertas, SLA compliance, tempo médio de ciclo por etapa, carga da equipe, entregas no prazo.
  - **Comercial:** taxa de conversão do pipeline, valor do pipeline por etapa, tempo de ciclo de vendas.
  - **Financeiro:** receita mensal, margem, ticket médio, LTV, CAC (se o custo de aquisição for registrado — **(SUP)**: não há campo de CAC no modelo; decisão D-P6).
  - **Retenção:** coortes de entrada por mês, % ainda ativo após 3/6/12 meses, churn mensal, receita recorrente (MRR) e sua retenção.
- O dashboard lê `metric_snapshots` (rápido e consistente) e os dados "ao vivo" (demandas de hoje, pipeline atual) direto das tabelas.
- Todo KPI tem **definição visível no clique** (ícone "?" com a fórmula e a fonte) — evita número sem contexto.

---

## 15. Notificações

**Canais:** in-app (sempre), e-mail (opt-in por tipo), WhatsApp (opt-in; **(SUP)**: exige成本/contrato com provedor — decisão D-P7).

**Eventos que geram notificação**
| Evento | Destinatário | Canal |
|---|---|---|
| Demanda criada (portal) | Editor responsável / gestor | in-app + e-mail |
| Demanda atribuída | Editor | in-app + e-mail |
| Menção em comentário | Mencionado | in-app + e-mail |
| Etapa alterada (visível ao cliente) | Contato do cliente | in-app + e-mail |
| Entrega liberada para aprovação | Contato do cliente | in-app + e-mail |
| Entrega aprovada | Editor | in-app |
| Contrato assinado | Owner + financeiro | in-app + e-mail |
| Fatura vencendo/vencida | Financeiro | in-app + e-mail |
| Lead sem ação há N dias | Owner do lead | in-app |
| SLA em risco | Editor + gestor | in-app |
| Convite de onboarding | Contato do cliente | e-mail |

**Implementação:** escrita em `notifications` (in-app) + linha em fila de envio (`notification_deliveries`); o dispatcher é uma Edge Function que processa e marca `sent_at`/`failed_at`, com retry exponencial. Preferências por usuário (`notification_preferences`) respeitadas na criação da notificação.

---

## 16. Assistente de IA

**Fluxo**
1. Usuário abre `/assistente` e escolhe o escopo: geral, cliente X, projeto Y.
2. Conversa persistida (`ai_conversations` / `ai_messages`).
3. O modelo é chamado via Route Handler no servidor, com **ferramentas** (tool-use) que rodam com o escopo do usuário:
   - `buscar_demandas(filtros)` — usa a policy de RLS do próprio usuário;
   - `resumir_demanda(demandId)` — retorna timeline, comentários, arquivos (metadados);
   - `criar_roteiro(briefing)` — gera texto de roteiro dentro do contexto do cliente;
   - `sugerir_proxima_acao(demandId)` — com base no estágio e nas pré-condições;
   - `consultar_contrato(clientId)` — devolve obrigações (sem valores, se o usuário não tiver permissão financeira);
   - `gerar_resumo_semanal()` — aggregating do escopo do usuário.
4. **Escopo é obrigatório:** sem escopo, as ferramentas rodam com o filtro "tudo que este usuário vê" (já filtrado por RLS).
5. Resposta com dados do cliente é registrada; botão de feedback (👍/👎) alimenta melhoria de prompt.
6. **Guardrails:** nenhuma saída é executada sem confirmação explícita quando a ferramenta escreve (ex.: "criar demanda"). Nada sai do servidor — a chave da API nunca chega ao browser.

---

## 17. Configurações e permissões

- **Etapas do workflow:** CRUD + matriz de transição + SLA por etapa + "pode liberar entrega".
- **Papéis e permissões:** matriz visual (checkboxes) com aviso explícito ao remover permissão crítica; papéis base não editáveis; papéis customizáveis criados por owner.
- **Usuários:** convite, ativação, suspensão, troca de papel, escopo (clientes/projetos).
- **Integrações:** Anthropic API, e-mail (Resend/SES), WhatsApp, analytics. Segredos em variáveis de ambiente da Vercel — nunca no banco e nunca na UI.
- **Onboarding (templates):** editor de seções e campos, ordem, obrigatoriedade, tipos (texto, lista, seletor de cor, upload, cartões de referência).
- **Notificações:** preferências padrão por papel.
- **LGPD:** janela de retenção, export, exclusão.
- **Chaves de API e webhooks:** issuance, revogação, escopo.

---

## 18. Conflitos entre módulos (detectados e resolvidos)

| Conflito | Resolução adotada |
|---|---|
| Kanban × Demandas (duas tabelas de estado) | **Uma tabela `demands`; Kanban é projeção.** Evita dessincronização. |
| "Concluída" (stage) × "aprovada" (delivery) | **Dois estados independentes.** A demanda avança por workflow; a entrega tem o próprio ciclo de aprovação do cliente. Uma demanda pode ter 2 entregas, uma entregue e outra em revisão. |
| Escopo do Editor: "demandas atribuídas" × "clientes que atendo" | **Atribuição manda.** Editor vê demandas atribuídas + de projetos onde é membro, **não** todas as demandas do cliente. |
| Valor contratual × escopo × faturamento | `contract_deliverables` (o quê, quanto, por ciclo) é a fonte; `invoices` referencia; `demand_id` na linha de fatura liga a produção ao faturamento. Fonte única: o contrato. |
| Onboarding "no bloqueia" × "bloqueia" | **Decisão: não bloqueia.** O onboarding é Orientador; se não vier, a produção começa com o briefing padrão (configurável por contrato — **(SUP)**). |
| `client_id` em comentários polimórficos | Função `private.entity_parent_client()` resolve o pai; RLS de comentário usa essa função. |
| Metric snapshot × dado "ao vivo" | Dashboard nunca mistura: KPIs de período vêm do snapshot (mesma base para todos); "hoje" vem da tabela. |
| Notificação de evento × evento de workflow | Notificações são **consumidor** de `demand_events` (event bus), não escrevem estado. Um evento gera no máximo uma notificação por destinatário (dedup por `event_id + user_id`). |
| Soft delete × FK | FKs usam `ON DELETE RESTRICT`; exclusão é soft; purge só após dependents limpos. |
| Contrato × fatura recorrente × idempotência | Job usa chave única `(contract_id, cycle_start)` — reexecução não duplica. |
