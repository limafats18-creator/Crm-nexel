# 09 — Fase 0: fundação entregue

> Documento de fechamento da Fase 0. O que foi construído, o que foi
> provado, o que **não** foi feito e por quê.

---

## 1. Escopo da Fase 0

O briefing definiu oito condições. A Fase 0existsiu para entregar a
**fundação**: banco, segurança, autenticação, permissões e estrutura
visual — com o resto da plataforma especificado, não implementado.

### Condições e como cada uma foi atendida

| # | Condição | Como foi atendida |
|---|---|---|
| 1 | Não implementar os 19 módulos de uma vez | Apenas 4 rotas com funcionamento real (`/app`, `/app/demandas`, `/app/clientes`, `/portal`, `/portal/solicitacoes`). Os demais módulos aparecem no menu marcados "Breve" — sem tela vazia enganosa |
| 2 | Priorizar fundação, segurança, auth, permissões, banco e estrutura visual | Foco integral: 9 migrações, 3 guardas de CI, autenticação por cookie httpOnly, 2 shells, design system com tokens |
| 3 | Não criar tabelas/funcionalidades sem justificar | Cada tabela tem comentário justificando a existência; o catálogo de permissões é a fonte da verdade e a justificativa do que existe |
| 4 | Permissões verificadas no backend **e** no banco, com testes reais de isolamento | 36 testes: 19 de RLS no banco + 11 de integração no gateway real (HTTP + RLS) + 6 de sessão E2E contra o servidor Next. Nenhum filtro de segurança só na UI |
| 5 | Não usar dados fictícios como reais | O seed cria **apenas** dados de referência (permissões, organização, etapas de workflow). Clientes, demandas e faturas vêm da operação. O dashboard mostra estados vazios explícitos, nunca números inventados |
| 6 | Não expor chaves administrativas ou segredos | `server-only` em `src/lib/supabase/admin.ts`; `service_role` só em variável de servidor; senhas de dev geradas e gravadas em arquivo ignorado pelo git; `.env*` no `.gitignore` |
| 7 | Alterações do banco por migrações versionadas e documentadas | 9 migrações em `supabase/migrations/`, cada uma com cabeçalho explicando o porquê |
| 8 | Testes de isolamento entre clientes e de editor sem financeiro | `tests/rls/isolation.test.ts` e `tests/integration/gateway.test.ts` — ambos cobrem os dois cenários |

---

## 2. O que existe e funciona

### 2.1 Banco de dados

- **27 tabelas** em 16 domínios, **21 enums**, **9 migrações**.
- **RLS ativa e forçada** em toda tabela do schema `public`, verificada por
  `scripts/check-rls-coverage.ts` — se alguém criar uma tabela sem RLS, o
  CI falha.
- Funções privilegiadas em `private` com `SECURITY DEFINER`,
  `search_path` fixo e `row_security = off` (evita recursão de policy).
- `audit_log` append-only: `REVOKE UPDATE, DELETE` para `authenticated`.
- Grantee explícito para `anon`, `authenticated`, `service_role`.

### 2.2 Permissões

- Catálogo canônico em `src/lib/permissions/catalog.ts` — **168
  permissões**, **371 concessões**.
- Auto-verificação na carga do módulo: uma concessão para uma permissão
  inexistente quebra o typecheck, não a produção.
- `scripts/check-permission-parity.ts` falha o CI em qualquer divergência
  entre TypeScript e banco.
- **ADR-005 travado em duas camadas**: o catálogo não dá `*.financial` ao
  `admin`, e a função `private.has_permission()` nega a ação `financial`
  ao papel `admin` mesmo que o banco seja alterado à mão.

### 2.3 Autenticação

- Sessão por **cookie httpOnly** (`@supabase/ssr`) — o token nunca é
  acessível ao JavaScript do browser.
  > **Atenção:** o padrão do `@supabase/ssr` é `httpOnly: false`. O app
  > passa `cookieOptions` explícito (`src/lib/supabase/cookie-options.ts`)
  > com `httpOnly: true`, `sameSite: 'lax'` e `secure` em produção. Sem
  > isso, o token de sessão seria legível por JavaScript — a proteção
  > contra roubo por XSS não existiria. O teste E2E verifica esse atributo.
- **Magic link** e **senha** implementados.
- O **papel vem do banco**, não do JWT: suspender um usuário ou trocar o
  papel tem efeito imediato.
- `getUser()` (valida no servidor de auth), nunca `getSession()` (que
  apenas decodifica o token localmente).
- Guardas: `requireUser`, `requireRole`, `requireShell`, `requireInternal`,
  `requireClient`.
- Redirect de destino decidido pelo **papel lido no banco**, nunca por
  parâmetro de URL (que seria forjável).
- `requireShell` distingue dois casos que não são o mesmo: quem está no
  shell errado é **redirecionado** para o seu shell (tem acesso legítimo);
  quem não tem a permissão vai para `/acesso-negado`.

### 2.4 Camadas de autorização

| Camada | Onde | Papel |
|---|---|---|
| 1 — fonte da verdade | RLS no Postgres | Filtra **linhas**. É ela que impede o vazamento entre empresas |
| 2 — aplicação | DAL + `assertCan` | Filtra **operações** e dá erro claro |
| 3 — interface | Menu e componentes | Apaga botões. Conveniência, nunca controle |

A navegação interna e a do portal são **derivadas do mesmo catálogo** que
os guards leem — menu e autorização não podem divergir.

### 2.5 Design system

Tokens em `src/app/globals.css` (`@theme` do Tailwind 4): marca
verde-limão, superfícies escuras, tipografia (Sora / Inter / JetBrains
Mono), raios, sombras, curva de movimento e bloco de `prefers-reduced-motion`.

Componentes base: `Button` (5 variantes), `Card`, `Badge`/`StatusDot`,
`StatCard`, `EmptyState`, `Icon` (glifos SVG inline, sem dependência).

### 2.6 Ambiente local sem Docker

`scripts/dev-gateway.ts` implementa o subconjunto da API do GoTrue +
PostgREST usado pelo app, sobre o Postgres portátil. O ponto que importa:
ele executa as queries **como o PostgREST faz** (`SET LOCAL ROLE` + claims
em `request.jwt.claims`), então a RLS de produção é a RLS de
desenvolvimento. Detalhes em `docs/08-ambiente-de-desenvolvimento.md`.

---

## 3. O que NÃO foi feito — e por quê

| Item | Motivo |
|---|---|
| 15 dos 19 módulos | Condição 1: a Fase 0 é fundação. Os itens não prontos aparecem no menu marcados "Breve" |
| Telas de CRUD (criar/editar demanda, upload, kanban) | Seria funcionalidade visual sem funcionamento real — proibido pela condição 5 |
| Tela de concessão de permissão financeira | ADR-005 diz que ela **não é necessária no MVP**. A estrutura (`user_permission_overrides`) já existe no banco |
| Multi-empresa por usuário | D-P3: não no MVP. O modelo (`memberships`, ADR-010) já permite sem refazer o banco |
| Storage API local | O binário oficial (Rust) não é distribuído para Windows. O upload entra na fase em que os arquivos forem implementados |
| Envio de e-mail local | O magic link cai em `/dev/outbox`. SMTP real é do Supabase hospedado |

**Nenhuma tela mostra dado fictício.** Quando não há registro, o estado
vazio explica o que aconteceu e por quê — inclusive quando o motivo é
escopo de permissão.

---

## 4. Verificação

```powershell
npm run typecheck   # ✓ sem erros
npm run build       # ✓ 12 rotas compiladas
npm test            # ✓ 36/36
npm run check:permissions  # ✓ paridade confirmada
npm run check:rls          # ✓ RLS completo
```

**Cobertura do teste de isolamento:**

| Cenário | Onde |
|---|---|
| Cliente não lê demanda de outra empresa | `tests/rls` + `tests/integration` |
| Cliente não lê cliente de outra empresa | `tests/rls` |
| Cliente não insere demanda para outra empresa | `tests/rls` |
| Cliente não move a própria demanda para outra empresa | `tests/rls` + `tests/integration` |
| Cliente não lê comentários internos | `tests/rls` |
| Editor não lê faturas, despesas, itens de fatura nem auditoria | `tests/rls` + `tests/integration` |
| Editor não insere fatura | `tests/rls` |
| Editor vê apenas demandas atribuídas a si | `tests/rls` |
| Admin **não** vê faturas (ADR-005) | `tests/rls` + `tests/integration` |
| Sócio vê tudo | `tests/rls` |
| Sem token, nenhum dado é devolvido | `tests/integration` |
| Filtro desconhecido é rejeitado, não ignorado | `tests/integration` |
| Coluna inexistente é rejeitada | `tests/integration` |

**Cobertura da sessão (E2E contra o servidor Next real):**

| Cenário | Onde |
|---|---|
| `/login` é pública e não expõe segredo | `tests/e2e` |
| Rota protegida redireciona sem sessão | `tests/e2e` |
| Login válido grava cookie httpOnly e libera a rota interna | `tests/e2e` |
| Cookie forjado não abre a rota interna | `tests/e2e` |
| Usuário interno no portal é devolvido ao app | `tests/e2e` |
| Logout invalida o acesso | `tests/e2e` |

---

## 5. Estado do repositório

```
ARQUITETURA.md              índice e decisões estruturais
docs/01..09                 arquitetura, permissões, dados, fluxos,
                            segurança, testes, decisões, ambiente, Fase 0
supabase/migrations/        9 migrações versionadas
supabase/local/bootstrap.sql  paridade local (roles, auth, storage)
src/lib/permissions/        catálogo canônico + verificação
src/lib/db/                 DAL (única camada que fala com o banco)
src/lib/auth/               sessão e guards
src/lib/supabase/           clientes (server, admin) + tipos gerados
src/components/             design system e shells
src/app/                    rotas: login, app, portal, callback
scripts/                    migração, seed, guardas, gateway, usuários
tests/rls/                  isolamento no banco
tests/integration/          fluxo completo pelo gateway
tests/e2e/                  sessão real contra o servidor Next
.github/workflows/ci.yml    typecheck, lint, guardas, testes, build
```

---

## 6. Próxima fase

A **Fase 1** implementa os módulos de operação sobre esta fundação:

1. Demandas — criação, edição, transição de etapa, comentários, anexos;
2. Kanban e calendário;
3. Clientes e contatos;
4. Arquivos — upload com a convenção de path `{client_id}/{entity}/{folder}/{uuid}.{ext}`;
5. Contratos e onboarding por token (ADR-003).

Cada módulo entra seguindo a mesma ordem: tabela justificada → policy RLS
→ catálogo de permissão → guard → UI → teste de isolamento. A ordem não é
estética: ela é o que garante que nenhuma funcionalidade exista sem que
seu controle de acesso exista antes.
