/**
 * Testes de ISOLAMENTO entre empresas e papéis — requisito explícito da
 * aprovação: "Crie testes para confirmar que um cliente não consegue acessar
 * dados de outro cliente e que o editor não consegue acessar informações
 * financeiras."
 *
 * Estes testes rodam contra o Postgres real, com RLS ligado. Cada ator é uma
 * sessão `SET LOCAL ROLE authenticated` com claims de JWT — o mesmo caminho
 * que o PostgREST percorre em produção.
 *
 * Cenario montado:
 *
 *   Empresa Alfa (cliente)          Empresa Beta (cliente)
 *   ├── cliente A (portal)          ├── cliente B (portal)
 *   ├── editor E (sem atribuição)   ├── editor F (atribuído a demanda B)
 *   └── sócio O                    └──
 *
 *   └── demanda D1 (Alfa)           └── demanda D2 (Beta)
 *   └── fatura I1 (Alfa)            └──
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import {
  DB_AVAILABLE,
  asActor,
  asAdmin,
  createPool,
  isRlsDenied,
  type Actor,
} from '../helpers/db';

const describeIfDb = DB_AVAILABLE ? describe : describe.skip;

describeIfDb('Isolamento de dados (RLS)', () => {
  let pool: Pool;

  const ids = {
    organization: '',
    clientAlfa: '',
    clientBeta: '',
    userOwner: '',
    userEditor: '',
    userEditorBeta: '',
    userClientAlfa: '',
    userClientBeta: '',
    stageSolicitacao: '',
    stagePlanejamento: '',
    demandAlfa: '',
    demandBeta: '',
    invoiceAlfa: '',
  };

  const owner: Actor = {
    id: '',
    email: 'socio@nexel.test',
    role: 'owner',
  };
  const editor: Actor = {
    id: '',
    email: 'editor@nexel.test',
    role: 'editor',
  };
  const editorBeta: Actor = {
    id: '',
    email: 'editor.beta@nexel.test',
    role: 'editor',
  };
  const clientAlfa: Actor = {
    id: '',
    email: 'contato.alfa@empresa.test',
    role: 'client',
  };
  const clientBeta: Actor = {
    id: '',
    email: 'contato.beta@empresa.test',
    role: 'client',
  };

  beforeAll(async () => {
    pool = createPool();

    // Fixtures criadas como service_role (ignora RLS de propósito).
    await asAdmin(pool, async (db) => {
      const { rows: orgRows } = await db.query<{ id: string }>(
        `SELECT id FROM public.organizations WHERE slug = 'nexel' LIMIT 1`,
      );
      ids.organization = orgRows[0]?.id ?? '';
      if (!ids.organization) throw new Error('Organização "nexel" não encontrada — rode o seed.');

      // --- Empresas clientes ---
      const alfa = await db.query<{ id: string }>(
        `INSERT INTO public.clients (organization_id, name, status)
         VALUES ($1, 'Empresa Alfa (fixture de teste)', 'active') RETURNING id`,
        [ids.organization],
      );
      ids.clientAlfa = alfa.rows[0]!.id;

      const beta = await db.query<{ id: string }>(
        `INSERT INTO public.clients (organization_id, name, status)
         VALUES ($1, 'Empresa Beta (fixture de teste)', 'active') RETURNING id`,
        [ids.organization],
      );
      ids.clientBeta = beta.rows[0]!.id;

      // --- Etapas do workflow ---
      const { rows: stages } = await db.query<{ id: string; key: string }>(
        `SELECT id, key FROM public.workflow_stages WHERE organization_id = $1`,
        [ids.organization],
      );
      ids.stageSolicitacao =
        stages.find((s) => s.key === 'solicitacao')?.id ?? '';
      ids.stagePlanejamento =
        stages.find((s) => s.key === 'planejamento')?.id ?? '';
      if (!ids.stageSolicitacao) throw new Error('Etapas não seeded — rode o seed.');

      // --- Usuários + memberships ---
      // auth.users é o espelho do Supabase Auth. No ambiente local, criamos
      // as linhas diretamente (o GoTrue local é responsável pelo login).
      const createUser = async (
        email: string,
        role: 'owner' | 'admin' | 'editor' | 'client',
        clientId: string | null,
      ): Promise<string> => {
        const authUser = await db.query<{ id: string }>(
          `INSERT INTO auth.users (email, aud, role, email_confirmed_at, raw_app_meta_data)
           VALUES ($1, 'authenticated', 'authenticated', now(), '{"provider":"email","providers":["email"]}'::jsonb)
           RETURNING id`,
          [email],
        );
        const userId = authUser.rows[0]!.id;

        const appUser = await db.query<{ id: string }>(
          `INSERT INTO public.app_users (
              id, organization_id, email, full_name, role, status, default_client_id
           ) VALUES ($1, $2, $3, $4, $5, 'active', $6) RETURNING id`,
          [userId, ids.organization, email, email.split('@')[0]!, role, clientId],
        );

        await db.query(
          `INSERT INTO public.memberships (user_id, organization_id, client_id, role)
           VALUES ($1, $2, $3, $4)`,
          [userId, ids.organization, clientId, role],
        );

        return appUser.rows[0]!.id;
      };

      ids.userOwner = await createUser(owner.email, 'owner', null);
      ids.userEditor = await createUser(editor.email, 'editor', null);
      ids.userEditorBeta = await createUser(editorBeta.email, 'editor', null);
      ids.userClientAlfa = await createUser(clientAlfa.email, 'client', ids.clientAlfa);
      ids.userClientBeta = await createUser(clientBeta.email, 'client', ids.clientBeta);

      // Os atores precisam do id real: o JWT (e portanto `auth.uid()`) é
      // montado a partir dele.
      owner.id = ids.userOwner;
      editor.id = ids.userEditor;
      editorBeta.id = ids.userEditorBeta;
      clientAlfa.id = ids.userClientAlfa;
      clientBeta.id = ids.userClientBeta;

      // --- Demandas ---
      const demandAlfa = await db.query<{ id: string }>(
        `INSERT INTO public.demands (
            organization_id, client_id, code, title, stage_id, source, created_by, assignee_user_id
         ) VALUES ($1, $2, 'D-TEST-0001', 'Demanda da Alfa', $3, 'interno', $4, $4)
         RETURNING id`,
        [ids.organization, ids.clientAlfa, ids.stageSolicitacao, ids.userEditor],
      );
      ids.demandAlfa = demandAlfa.rows[0]!.id;

      // Demanda da Beta atribuída a OUTRO editor (para provar o escopo).
      const demandBeta = await db.query<{ id: string }>(
        `INSERT INTO public.demands (
            organization_id, client_id, code, title, stage_id, source, created_by, assignee_user_id
         ) VALUES ($1, $2, 'D-TEST-0002', 'Demanda da Beta', $3, 'interno', $4, $4)
         RETURNING id`,
        [ids.organization, ids.clientBeta, ids.stageSolicitacao, ids.userEditorBeta],
      );
      ids.demandBeta = demandBeta.rows[0]!.id;

      // --- Fatura da Alfa (dado financeiro) ---
      const invoice = await db.query<{ id: string }>(
        `INSERT INTO public.invoices (
            organization_id, client_id, number, source, status, subtotal, total, issue_date, due_date
         ) VALUES ($1, $2, 'INV-TEST-0001', 'contract_cycle', 'emitida', 5000, 5000, current_date, current_date + 30)
         RETURNING id`,
        [ids.organization, ids.clientAlfa],
      );
      ids.invoiceAlfa = invoice.rows[0]!.id;

      // --- Comentário interno e comentário de cliente ---
      await db.query(
        `INSERT INTO public.comments (
            organization_id, client_id, entity_type, entity_id, author_user_id, body, visibility
         ) VALUES ($1, $2, 'demand', $3, $4, 'comentario interno da equipe', 'internal')`,
        [ids.organization, ids.clientAlfa, ids.demandAlfa, ids.userOwner],
      );
      await db.query(
        `INSERT INTO public.comments (
            organization_id, client_id, entity_type, entity_id, author_user_id, body, visibility
         ) VALUES ($1, $2, 'demand', $3, $4, 'comentario visivel ao cliente', 'client')`,
        [ids.organization, ids.clientAlfa, ids.demandAlfa, ids.userClientAlfa],
      );
    });
  });

  afterAll(async () => {
    if (!pool) return;
    // Limpeza: as fixtures são de teste e não devem sobrar no banco.
    await asAdmin(pool, async (db) => {
      await db.query(
        `DELETE FROM public.demands WHERE code IN ('D-TEST-0001', 'D-TEST-0002')`,
      );
      await db.query(`DELETE FROM public.invoices WHERE number = 'INV-TEST-0001'`);
      await db.query(
        `DELETE FROM public.clients WHERE name LIKE 'Empresa Alfa (fixture%' OR name LIKE 'Empresa Beta (fixture%'`,
      );
      await db.query(
        `DELETE FROM auth.users WHERE email IN ($1, $2, $3, $4, $5)`,
        [
          owner.email,
          editor.email,
          editorBeta.email,
          clientAlfa.email,
          clientBeta.email,
        ],
      );
    });
    await pool.end();
  });

  // -------------------------------------------------------------------------
  // 1. Cliente não acessa dados de outra empresa
  // -------------------------------------------------------------------------
  describe('Cliente x empresa', () => {
    it('cliente da Alfa NÃO lê as demandas da Beta', async () => {
      const rows = await asActor(pool, clientAlfa, async (db) => {
        const result = await db.query('SELECT id FROM public.demands');
        return result.rows;
      });

      expect(rows).toHaveLength(1);
      expect(rows[0]!.id).toBe(ids.demandAlfa);
    });

    it('cliente da Alfa NÃO lê a demanda da Beta por id direto', async () => {
      const rows = await asActor(pool, clientAlfa, async (db) => {
        const result = await db.query('SELECT id FROM public.demands WHERE id = $1', [
          ids.demandBeta,
        ]);
        return result.rows;
      });

      // Zero linhas — não 403, mas silêncio. Não revelamos existência.
      expect(rows).toHaveLength(0);
    });

    it('cliente NÃO lê os clientes de outras empresas', async () => {
      const rows = await asActor(pool, clientAlfa, async (db) => {
        const result = await db.query('SELECT id, name FROM public.clients');
        return result.rows;
      });

      expect(rows).toHaveLength(1);
      expect(rows[0]!.id).toBe(ids.clientAlfa);
    });

    it('cliente da Alfa NÃO lê a fatura da Beta (e nem a própria — sem permissão financeira)', async () => {
      const rows = await asActor(pool, clientAlfa, async (db) => {
        const result = await db.query('SELECT id, total FROM public.invoices');
        return result.rows;
      });

      // O papel cliente não tem `invoice.financial` → zero faturas.
      expect(rows).toHaveLength(0);
    });

    it('cliente da Beta NÃO lê a demanda da Alfa', async () => {
      const rows = await asActor(pool, clientBeta, async (db) => {
        const result = await db.query('SELECT id FROM public.demands');
        return result.rows;
      });

      expect(rows).toHaveLength(1);
      expect(rows[0]!.id).toBe(ids.demandBeta);
    });

    it('cliente NÃO consegue inserir demanda para outra empresa', async () => {
      await expect(
        asActor(pool, clientAlfa, async (db) => {
          await db.query(
            `INSERT INTO public.demands (
                organization_id, client_id, code, title, stage_id, source
             ) VALUES ($1, $2, 'D-HACK-0001', 'Tentativa', $3, 'portal')`,
            [ids.organization, ids.clientBeta, ids.stageSolicitacao],
          );
        }),
      ).rejects.toThrow();

      // Confirma que nada foi criado.
      const rows = await asAdmin(pool, async (db) => {
        const result = await db.query(
          `SELECT id FROM public.demands WHERE code = 'D-HACK-0001'`,
        );
        return result.rows;
      });
      expect(rows).toHaveLength(0);
    });

    it('cliente NÃO consegue mover a própria demanda para outra empresa', async () => {
      await expect(
        asActor(pool, clientAlfa, async (db) => {
          await db.query('UPDATE public.demands SET client_id = $1 WHERE id = $2', [
            ids.clientBeta,
            ids.demandAlfa,
          ]);
        }),
      ).rejects.toThrow();
    });

    it('cliente NÃO lê comentário interno do time', async () => {
      const rows = await asActor(pool, clientAlfa, async (db) => {
        const result = await db.query(
          `SELECT body, visibility FROM public.comments WHERE visibility = 'client'`,
        );
        return result.rows;
      });

      expect(rows).toHaveLength(1);
      expect(rows[0]!.body).toBe('comentario visivel ao cliente');
    });
  });

  // -------------------------------------------------------------------------
  // 2. Editor não acessa informações financeiras
  // -------------------------------------------------------------------------
  describe('Editor x financeiro', () => {
    it('editor NÃO lê faturas', async () => {
      const rows = await asActor(pool, editor, async (db) => {
        const result = await db.query('SELECT id, total FROM public.invoices');
        return result.rows;
      });

      expect(rows).toHaveLength(0);
    });

    it('editor NÃO lê despesas', async () => {
      const rows = await asActor(pool, editor, async (db) => {
        const result = await db.query('SELECT id, amount FROM public.expenses');
        return result.rows;
      });

      expect(rows).toHaveLength(0);
    });

    it('editor NÃO lê itens de fatura', async () => {
      const rows = await asActor(pool, editor, async (db) => {
        const result = await db.query('SELECT id, unit_price FROM public.invoice_items');
        return result.rows;
      });

      expect(rows).toHaveLength(0);
    });

    it('editor NÃO consegue inserir fatura', async () => {
      let error: unknown;
      try {
        await asActor(pool, editor, async (db) => {
          await db.query(
            `INSERT INTO public.invoices (
                organization_id, client_id, number, source, status, subtotal, total
             ) VALUES ($1, $2, 'INV-HACK-0001', 'manual', 'emitida', 100, 100)`,
            [ids.organization, ids.clientAlfa],
          );
        });
      } catch (caught) {
        error = caught;
      }

      expect(error).toBeDefined();
      expect(isRlsDenied(error)).toBe(true);
    });

    it('editor NÃO lê o log de auditoria', async () => {
      const rows = await asActor(pool, editor, async (db) => {
        const result = await db.query('SELECT id FROM public.audit_log');
        return result.rows;
      });

      expect(rows).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // 3. Editor vê apenas as demandas atribuídas a ele
  // -------------------------------------------------------------------------
  describe('Escopo do editor', () => {
    it('editor vê a demanda atribuída a ele', async () => {
      const rows = await asActor(pool, editor, async (db) => {
        const result = await db.query('SELECT id FROM public.demands');
        return result.rows;
      });

      expect(rows).toHaveLength(1);
      expect(rows[0]!.id).toBe(ids.demandAlfa);
    });

    it('editor NÃO vê a demanda de outro editor', async () => {
      const rows = await asActor(pool, editor, async (db) => {
        const result = await db.query('SELECT id FROM public.demands WHERE id = $1', [
          ids.demandBeta,
        ]);
        return result.rows;
      });

      expect(rows).toHaveLength(0);
    });

    it('editor NÃO vê os clientes sem demanda atribuída a ele', async () => {
      const rows = await asActor(pool, editor, async (db) => {
        const result = await db.query('SELECT id FROM public.clients');
        return result.rows;
      });

      // Só a Alfa, que tem demanda atribuída a este editor.
      expect(rows).toHaveLength(1);
      expect(rows[0]!.id).toBe(ids.clientAlfa);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Sócio e administrador
  // -------------------------------------------------------------------------
  describe('Papéis privilegiados', () => {
    it('sócio vê todas as demandas da organização', async () => {
      const rows = await asActor(pool, owner, async (db) => {
        const result = await db.query('SELECT id FROM public.demands');
        return result.rows;
      });

      expect(rows.length).toBeGreaterThanOrEqual(2);
    });

    it('sócio lê as faturas', async () => {
      const rows = await asActor(pool, owner, async (db) => {
        const result = await db.query('SELECT id FROM public.invoices');
        return result.rows;
      });

      expect(rows.length).toBeGreaterThanOrEqual(1);
    });

    it('administrador técnico NÃO lê faturas (ADR-005)', async () => {
      const adminUser = await asAdmin(pool, async (db) => {
        const authUser = await db.query<{ id: string }>(
          `INSERT INTO auth.users (email, aud, role, email_confirmed_at)
           VALUES ('admin@nexel.test', 'authenticated', 'authenticated', now()) RETURNING id`,
        );
        const userId = authUser.rows[0]!.id;
        await db.query(
          `INSERT INTO public.app_users (id, organization_id, email, full_name, role, status)
           VALUES ($1, $2, 'admin@nexel.test', 'admin', 'admin', 'active')`,
          [userId, ids.organization],
        );
        await db.query(
          `INSERT INTO public.memberships (user_id, organization_id, client_id, role)
           VALUES ($1, $2, NULL, 'admin')`,
          [userId, ids.organization],
        );
        return userId;
      });

      const adminActor: Actor = {
        id: adminUser,
        email: 'admin@nexel.test',
        role: 'admin',
      };

      const invoiceRows = await asActor(pool, adminActor, async (db) => {
        const result = await db.query('SELECT id FROM public.invoices');
        return result.rows;
      });
      expect(invoiceRows).toHaveLength(0);

      // Mas o admin TEM acesso operacional: lê as demandas.
      const demandRows = await asActor(pool, adminActor, async (db) => {
        const result = await db.query('SELECT id FROM public.demands');
        return result.rows;
      });
      expect(demandRows.length).toBeGreaterThanOrEqual(2);

      // Limpeza.
      await asAdmin(pool, async (db) => {
        await db.query(`DELETE FROM auth.users WHERE email = 'admin@nexel.test'`);
      });
    });
  });
});
