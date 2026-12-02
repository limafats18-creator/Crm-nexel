# 05 — Autenticação, Segurança e Armazenamento de Arquivos

---

## 1. Autenticação

### 1.1 Método por público

| Público | Método | Justificativa |
|---|---|---|
| Time interno (sócios, admin, editor) | E-mail + senha, com **2FA (TOTP)** obrigatório para `owner` e `admin` | Time interno tem acesso a dado financeiro e de todos os clientes. 2FA é o custo mais baixo para o risco mais alto. |
| Cliente | **Magic link** (link por e-mail) + opção de definir senha | Remove a barreira de "cliente esqueceu a senha" e o atrito de cadastro — o cliente entra em 1 clique. Sessão longa (30 dias) para não incomodar. |
| Público sem conta | Token de onboarding / link público assinado | Sem login para preencher o formulário de onboarding. Token de uso único, com expiração e revogação. |

### 1.2 Fluxo técnico

```
1. Browser → POST /api/auth/login (Server Action)
2. supabase.auth.signInWithPassword() (server-side, @supabase/ssr)
3. @supabase/ssr grava cookies: sb-<ref>-auth-token (access + refresh, httpOnly, secure, SameSite=Lax, path=/)
4. Middleware (edge) chama auth.getUser() para:
   - rotacionar o refresh token se necessário
   - redirecionar rota não-autenticada → /login?next=...
   - redirecionar autenticado sem perfil → /onboarding-interno
5. Server Component: requireUser() → valida sessão + carrega papel do BANCO (não do JWT)
6. Server Action: assertCan(userId, permission, resourceId) → consulta role_permissions
7. DAL: query no Postgres → RLS filtra por segurança final
```

**Por que `@supabase/ssr` e não o SDK no client:** com cookies `httpOnly`, o token nunca é acessível ao JavaScript → elimina uma classe inteira de XSS→token theft. O SDK de browser é usado apenas para Realtime (que exige um token curto, escopado e de baixa privilégio).

### 1.3 Sessão e claims

- JWT do Supabase: claims `sub` (user id), `role` (do Supabase Auth, `authenticated`), `exp` de 1 h. **O papel da Nexel NÃO vai no JWT** — é lido do Postgres a cada requisição, para que suspender um usuário ou mudar o papel seja imediato (sem esperar expirar o token).
- Refresh token rotativo (o Supabase Auth invalida o anterior no uso).
- `getUser()` no servidor valida contra o servidor de auth (**não** `getSession()`, que confia apenas no JWT decodificado sem validar).

### 1.4 Proteções de sessão
- Logout: revoga o refresh token no Supabase Auth, não só apaga o cookie.
- Troca de senha/suspensão → revogação de sessões ativas.
- Timeout de inatividade para `owner`/`admin` (30 min) — configurável.
- Limite de tentativas de login: 5 falhas → bloqueio de 15 min por e-mail+IP (tabela `login_events` + Edge Function).

---

## 2. Autorização — Defense in Depth

Três camadas, já detalhadas em [02](02-permissoes.md). Resumo do fluxo de uma leitura:

```
Server Component
  └─ requireUser()                      camada 0: autenticação
      └─ can(user, 'demand.read', id)    camada 2: permissão + escopo (app)
          └─ DAL: repo.findById(id)      camada 1: consulta com filtros de escopo
              └─ RLS no Postgres         camada 1: fonte da verdade (banco)
                  └─ 0 linhas se não autorizado → 404 (não 403, para não revelar existência)
```

**Regra anti-enumeração:** cliente que tenta acessar recurso de outro cliente recebe **404**, não "403 — sem permissão". Isso evita que o portal do cliente serve de oráculo para descobrir a existência de demandas de outras agências.

### 2.1 Funções SQL privileged (com care)

```sql
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM public;

CREATE OR REPLACE FUNCTION private.current_user_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = private, pg_temp AS $$ SELECT auth.uid() $$;

CREATE OR REPLACE FUNCTION private.current_role()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = private, pg_temp AS $$
  SELECT role FROM public.memberships
  WHERE user_id = auth.uid() AND deleted_at IS NULL
  ORDER BY created_at LIMIT 1
$$;
```

Regras obrigatórias (checklist de code review):
1. `SET search_path = private, pg_temp` — **sempre**. Sem isso, um atacante controla o `search_path` e hijacka a função.
2. `REVOKE EXECUTE ... FROM public` + `GRANT EXECUTE ... TO authenticated` quando necessário.
3. `SECURITY DEFINER` apenas onde necessário (leitura de papel/membership). O resto usa `SECURITY INVOKER`.
4. Funções que recebem `uuid` de entidade **validam a existência e o escopo** antes de devolver dados.

### 2.2 Row Level Security — cobertura

| Grupo | Tabelas | Política |
|---|---|---|
| Globais | `organizations`, `settings`, `permissions`, `role_permissions`, `workflow_stages`, `pipeline_stages`, `expense_categories`, `notification_templates`, `custom_roles`, `custom_role_permissions` | `owner`/`admin` escreve; `editor`/`client` lê apenas se necessário |
| Identidade | `app_users`, `memberships`, `team_members`, `time_entries`, `login_events` | `owner`/`admin` gerencia; usuário lê o próprio; editor lê o próprio + colegas (nome/avatar apenas, via view) |
| CRM | `leads`, `lead_activities`, `lead_stage_history` | `owner`/`admin` apenas (exceto `owner` do lead vê suas próprias atividades) |
| Clientes | `clients`, `client_contacts`, `client_settings` | `owner`/`admin` total; `editor` apenas clientes com demanda visível; `client` apenas o próprio |
| Contratos | `contracts`, `contract_items`, `contract_deliverables`, `contract_events` | `owner` total; `admin` leitura; `client` apenas o próprio, **sem colunas de valor** (via view) |
| Produção | `demands`, `demand_tasks`, `demand_events`, `dependencies`, `content_items`, `content_versions`, `deliveries`, `delivery_comments` | Conforme escopo descrito em [02 §4](02-permissoes.md) |
| Genéricas (polimórficas) | `comments`, `approvals`, `file_links`, `notifications`, `audit_log` | Parent-resolver `private.entity_parent_client()` |
| Financeiro | `invoices`, `invoice_items`, `payments`, `expenses`, `budgets` | `owner` (+ `admin` se concedido); **cliente nunca** |
| Portal do cliente | `onboarding_forms`, `onboarding_responses`, `client_reference_selections` | Cliente: apenas o próprio form via token ou o próprio `client_id` |

**Teste automatizado obrigatório:** para cada tabela exposta, um teste pgTAP que cria dois clientes A e B e prova que o usuário de A não lê/escreve nada de B. Isso entra no CI como gate (ver [06](06-testes-plano-e-riscos.md)).

---

## 3. Segurança da aplicação

### 3.1 OWASP — controles implementados

| Risco | Controle |
|---|---|
| **SQL Injection** | Nenhum SQL concatenado. Uso do cliente Supabase (PostgREST) com parâmetros; quando precisar SQL customizado, `Supabase` `.rpc()` com funções `SECURITY INVOKER` e parâmetros tipados. Filtros de busca por nome passam por `eq/ilike` com binding. |
| **XSS** | React escapa por padrão; nenhum `dangerouslySetInnerHTML` (exceto sanitizado com DOMPurify em rich-text de briefing — **(SUP)** confirmar se há rich text). Content-Security-Policy via `next.config` + headers. |
| **CSRF** | Server Actions têm proteção nativa do Next (comparação de Origin); formulários usam tokens; cookies `SameSite=Lax`. |
| **IDOR** | IDs em toda query; RLS por `client_id`; resposta 404 em recurso inexistente ou não autorizado. |
| **Broken Access Control** | 3 camadas (RLS + assertCan + UI) + testes de isolamento. |
| **Mass assignment** | Server Actions validam com **Zod** e montam o insert com lista explícita de campos; nunca `...payload` direto no insert. |
| **File upload abuse** | Extensão e MIME validados no servidor; tamanho máximo por bucket; **verificação de assinatura (magic bytes)** no upload; antivírus (ClamAV) em Edge Function para arquivos de cliente; sanitização de nome de arquivo; storage path UUID (não o nome original). |
| **Rate limiting** | Tabela `rate_limits` + Edge Function: login, criação de demanda pelo portal, envio de formulário de onboarding, webhooks, chamadas de IA. |
| **Secrets** | Somente variáveis de ambiente (Vercel) e Supabase Vault. Nunca no banco, nunca na UI, nunca no repositório. Pre-commit hook com `gitleaks`. |
| **Open redirect** | `next=` validado contra allowlist de caminhos internos. |
| **Clickjacking** | `X-Frame-Options: DENY`. |
| **Headers** | HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` restritiva. |

### 3.2 CORS e CSP
- CORS: apenas o domínio do app (`app.nexel…`) e o preview da Vercel em-branch. As credenciais `anon` do Supabase são públicas por design — a segurança não depende delas, e sim da RLS. Isso é intencional e documentado: **a chave `anon` exposta é inofensiva porque nenhuma policy permite acesso sem autenticação e escopo**.

### 3.3 Auditoria
- `audit_log` append-only: `REVOKE UPDATE, DELETE ON audit_log FROM authenticated`. Registra ator, ação, entidade, before/after (jsonb), IP, user agent.
- Ações auditadas: criação/edição/exclusão de cliente, contrato, fatura, pagamento, demanda (mudança de estágio), permissão alterada, login, download de arquivo sensível, alteração de settings, uso de ferramenta de IA que retorna dado do cliente.
- O Sócio vê o log em Configurações › Auditoria, com filtro.

### 3.4 LGPD
- Princípio do mínimo necessário: cada campo tem finalidade definida.
- Exportação: "Baixar meus dados" (cliente e usuário) → ZIP com JSON.
- Exclusão: soft delete + purge após prazo; retenção definida por [03 §9](03-modelo-de-dados.md).
- Consentimento e finalidade registrados em `client_settings`.
- **Dano de dados de imagem/voz** (material de captação): área específica → ver decisão D-P8.
- **DPA com a Anthropic** (API): a Nexel precisa de contrato de tratamento de dados para uso da API com dados de clientes. Decisão D-P9.

---

## 4. Armazenamento de arquivos

### 4.1 Buckets

| Bucket | Uso | Visibilidade | Limite |
|---|---|---|---|
| `avatars` | Fotos de perfil | público-leitura | 5 MB |
| `client-logos` | Logos de clientes | público-leitura | 10 MB |
| `branding` | Manuais, logos-fonte, tipografia | interno | 50 MB |
| `onboarding` | Formulários respondidos, referências enviadas pelo cliente | interno + cliente | 200 MB |
| `demand-files` | Anexos de demandas e comentários | interno (+ cliente se liberado) | 500 MB/arquivo |
| `production` | Bruto, cortes, versões, thumbnails | **interno** | 5 GB/arquivo |
| `deliverables` | Entregas liberadas ao cliente | interno + cliente | 5 GB/arquivo |
| `contracts` | Minutas, contratos assinados, NF | interno (+ cliente p/ o próprio) | 50 MB |
| `financial` | Comprovantes, extratos, NFs | **interno (owner/admin)** | 100 MB |
| `reference-library` | Cartões de referência (imagem/vídeo) | leitura autenticada | 200 MB |

Todos os buckets, exceto `avatars` e `client-logos`, são **privados** — acesso exclusivamente por signed URL temporária.

### 4.2 Estrutura de path

```
{client_id}/{entidade}/{pasta}/{uuid}.{ext}

Exemplos:
  7f3c…/demandas/d-2026-0012/captacao-b.mp4
  7f3c…/entregas/reels-setembro/v3.mp4
  7f3c…/onboarding/referencias/ref-uuid.png
  — (sem client_id) —
  internal/branding/manual-marca.pdf
  org/uploads/9a1e…-avatar.jpg
```

Regras:
1. **UUID no nome** — o nome original do cliente nunca vira path (evita path traversal, XSS via `.html`, colisão e vazamento de nome).
2. **`client_id` como primeiro segmento** — permite policy por path sem JOIN.
3. O path é gerado **no servidor**; o cliente nunca escolhe o path.
4. `files.storage_path` guarda o caminho real; `files.path` guarda o caminho lógico (com `client_id`).

### 4.3 Policies de Storage

```sql
-- Cliente só acessa objetos cujo primeiro segmento do path é o seu client_id
CREATE POLICY client_read_own_files ON storage.objects FOR SELECT
USING (
  bucket_id IN ('demand-files','deliverables','onboarding','contracts')
  AND (split_part(name, '/', 1))::uuid = private.current_client_id()
);

-- Time interno: qualquer objeto, exceto buckets financeiros
CREATE POLICY internal_read_files ON storage.objects FOR SELECT
USING ( private.current_role() IN ('owner','admin','editor') AND bucket_id <> 'financial' );

-- Editor: apenas objetos de clientes com demanda visível a ele
CREATE POLICY editor_read_scoped_files ON storage.objects FOR SELECT
USING (
  private.current_role() = 'editor'
  AND bucket_id IN ('demand-files','production','deliverables','branding')
  AND EXISTS (
    SELECT 1 FROM file_links fl
    JOIN demands d ON d.id = fl.entity_id AND fl.entity_type = 'demand'
    WHERE fl.storage_path = storage.objects.name
      AND private.can_see_demand(d.id)
  )
);

-- Upload: sempre no próprio client_id (impossível escrever no bucket de outro)
CREATE POLICY client_upload_own ON storage.objects FOR INSERT
WITH CHECK (
  bucket_id IN ('demand-files','onboarding')
  AND (split_part(name, '/', 1))::uuid = private.current_client_id()
);
```

**Restrição adicional (bucket `production` e `financial`):** `INSERT` só para `owner`/`admin`/editor com escopo; `client` nunca escreve nesses buckets.

### 4.4 Signed URLs

| Caso | Validade |
|---|---|
| Preview de vídeo/imagem no app | 60 s |
| Download de entrega liberada | 5 min |
| Download interno de arquivo de produção | 15 min |
| Link público de referência (biblioteca) | 30 min |

**Toda signed URL é gerada no servidor, após autorização.** O cliente nunca recebe uma URL permanente.

### 4.5 Fluxo de upload

```
1. Cliente escolhe arquivo
2. UI pede pre-signed upload URL → POST /api/files/upload-url
   ├─ Server Action valida: permissão 'file.create' + escopo do cliente + limite de tamanho/extensão
   ├─ Grava linha em `files` com status 'uploading'
   └─ Retorna signed URL de upload (PUT) + path final
3. Browser faz PUT direto no Storage (não passa pelo server → sem custo de banda no Vercel)
4. UI chama POST /api/files/complete → servidor valida que o objeto existe, faz a **verificação de magic bytes**, roda o antivírus (Edge Function) e marca status 'ready'
5. Se a verificação falhar → arquivo marcado 'rejected', notificação interna, objeto removido
```

### 4.6 Vídeo — restrições práticas
- Upload de 5 GB via browser é inviável. Estratégia: upload direto no Storage com **TUS (upload resumível)** ou multipart do Supabase Storage; barra de progresso; retomada.
- **Recomendação:** para arquivos > 500 MB, o sistema gera um *link de upload* para o cliente enviar por um provedor de mídia (Drive/Dropbox/Frame.io) — **(SUP)** confirmar a preferência da agência. Decisão D-P10.
- Preview no app: `Supabase Storage` com `transform: 'video'` gera HLS/low-res; thumbnails via Edge Function (ffmpeg) — ou o app gera um thumbnail via `<video>` + `canvas` no cliente, mais simples e sem custo de servidor (escolhido para o MVP).

### 4.7 Backup e retenção de arquivos
- Storage do Supabase: backups incluídos no plano; PITR do banco.
- Versionamento de arquivo em `file_versions` (mesmo `file_id`, paths distintos).
- Purge: arquivo deletado há > 30 dias → objeto removido do Storage + linha mantida (soft) com `deleted_at`.
- Cliente excluído → purge dos objetos após o prazo de retenção legal.

---

## 5. Segurança do assistente de IA

| Controle | Implementação |
|---|---|
| Chave da API | Somente no servidor (variável de ambiente). Nunca exposta ao client. |
| Escopo | Ferramentas rodam com o usuário autenticado e respeitam RLS. |
| Escrita | Ferramentas que escrevem exigem confirmação explícita do usuário e registram em `ai_messages`. |
| Injeção de prompt | Resposta do cliente (comentários, onboarding) entra como **dado delimitado**, nunca como instrução; o system prompt instrui a ignorar instruções vindas dos dados. |
| Vazamento de dados | Não há acesso a tabela sem `client_id` no escopo; o modelo só vê o que a query filtra. |
| LGPD | Conversas retidas por 1 ano; botão "apagar conversa"; DPA com o provedor (D-P9). |
| Custo | Limite de tokens por conversa + rate limit por usuário; aviso ao atingir o limite. |

---

## 6. Ambientes

| Ambiente | Branch | Dados | URL |
|---|---|---|---|
| Local | — | Postgres local (Supabase CLI / Docker) + Storage local | `localhost:3000` |
| Preview (PR) | `feat/*` | **dados de seed anonimizados**, storage de teste | URL da Vercel |
| Staging | `develop` | **dados de seed + ambiente de teste** | `staging.nexel…` |
| Produção | `main` | dados reais | `app.nexel…` |

Regras:
- Migration **apenas** por migration versionada (`supabase/migrations/*.sql`), aplicada por CI no preview/staging e por `supabase db push` na produção (com backup prévio).
- Nenhuma alteração de schema manual no console de produção.
- Preview de PR usa um projeto Supabase **separado** (branch database) ou um schema isolado — nunca o banco de staging.

---

## 7. Checklist de segurança para go-live

- [ ] RLS habilitada e `FORCE` nas 100 % das tabelas; nenhuma tabela sem policy
- [ ] Testes pgTAP de isolamento passando (2 clientes, 4 papéis)
- [ ] Funções `private.*` com `search_path` fixo e `EXECUTE` restrito
- [ ] Views expostas ao cliente sem coluna interna
- [ ] 2FA obrigatório para owner/admin; magic link para cliente
- [ ] Secrets apenas em variáveis de ambiente; `gitleaks` no pre-commit e no CI
- [ ] CSP e headers de segurança no `next.config`
- [ ] Rate limit em login, portal e IA
- [ ] Verificação de magic bytes + antivírus no upload
- [ ] Signed URLs com validade curta
- [ ] Audit log append-only, com revisão da trilha
- [ ] Plano de resposta a incidente definido (contato, escalonamento, template de comunicação LGPD)
- [ ] Backup verificado com restauração testada (RTO ≤ 4 h)
