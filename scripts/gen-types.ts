/**
 * Gera os tipos TypeScript do banco a partir do Postgres em execução.
 *
 * Equivalente ao `supabase gen types typescript`, mas sem Docker: a
 * introspecção é feita direto no catálogo do Postgres. O arquivo gerado é
 * `src/lib/supabase/database.types.ts` e é versionado — os tipos do
 * cliente Supabase ficam sempre em dia com as migrações.
 *
 * Uso: npm run db:types
 */

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { loadEnv } from './lib/env';
import { isMainModule } from './lib/main';

type ColumnRow = {
  table_name: string;
  column_name: string;
  data_type: string;
  udt_name: string;
  is_nullable: 'YES' | 'NO';
  column_default: string | null;
};

type EnumRow = { udt_name: string; label: string };
type ConstraintRow = { table_name: string; constraint_name: string; constraint_type: string };

/** Converte um tipo do Postgres em tipo TypeScript. */
function tsType(dataType: string, udtName: string): string {
  switch (dataType) {
    case 'boolean':
      return 'boolean';
    case 'smallint':
    case 'integer':
    case 'bigint':
      return 'number';
    case 'numeric':
    case 'real':
    case 'double precision':
    case 'money':
      return 'number';
    case 'uuid':
      return 'string';
    case 'json':
    case 'jsonb':
      return 'Json';
    case 'date':
      return 'string';
    case 'timestamp with time zone':
    case 'timestamp without time zone':
      return 'string';
    case 'uuid[]':
    case 'text[]':
      return 'string[]';
    case 'USER-DEFINED':
      // Enum do próprio schema: o nome do tipo já é o alias gerado.
      return udtName;
    default:
      break;
  }
  if (udtName === 'ARRAY') return 'unknown[]';
  return 'string';
}

/** Aplica a nulabilidade ao tipo. */
function nullable(type: string, isNullable: boolean): string {
  return isNullable ? `${type} | null` : type;
}

/** Escapa um identificador para uso como chave de objeto em TS. */
function key(name: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name);
}

async function main(): Promise<void> {
  const env = loadEnv();
  const client = new Client({ connectionString: env.DATABASE_URL });
  await client.connect();

  try {
    const { rows: columns } = await client.query<ColumnRow>(
      `SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name <> 'schema_migrations'
        ORDER BY table_name, ordinal_position`,
    );

    const { rows: enums } = await client.query<EnumRow>(
      `SELECT t.typname AS udt_name, e.enumlabel AS label
         FROM pg_type t
         JOIN pg_enum e ON e.enumtypid = t.oid
         JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public'
        ORDER BY t.typname, e.enumsortorder`,
    );

    const { rows: constraints } = await client.query<ConstraintRow>(
      `SELECT tc.table_name, tc.constraint_name, tc.constraint_type
         FROM information_schema.table_constraints tc
        WHERE tc.table_schema = 'public'
          AND tc.constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE')
        ORDER BY tc.table_name, tc.constraint_name`,
    );

    // ---------------------------------------------------------------- enums
    const enumMap = new Map<string, string[]>();
    for (const row of enums) {
      const list = enumMap.get(row.udt_name) ?? [];
      list.push(row.label);
      enumMap.set(row.udt_name, list);
    }

    // --------------------------------------------------------------- tabelas
    const tableMap = new Map<string, ColumnRow[]>();
    for (const row of columns) {
      const list = tableMap.get(row.table_name) ?? [];
      list.push(row);
      tableMap.set(row.table_name, list);
    }

    const pkByTable = new Map<string, string[]>();
    const fkByTable = new Map<string, { column: string; refTable: string; refColumn: string }[]>();

    const { rows: fkDetails } = await client.query<{
      table_name: string;
      column_name: string;
      foreign_table_name: string;
      foreign_column_name: string;
    }>(
      `SELECT tc.table_name,
              kcu.column_name,
              ccu.table_name  AS foreign_table_name,
              ccu.column_name AS foreign_column_name
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON kcu.constraint_name = tc.constraint_name
          AND kcu.table_schema = tc.table_schema
         JOIN information_schema.constraint_column_usage ccu
           ON ccu.constraint_name = tc.constraint_name
          AND ccu.table_schema = tc.table_schema
        WHERE tc.table_schema = 'public'
          AND tc.constraint_type = 'FOREIGN KEY'`,
    );

    for (const c of constraints) {
      if (c.constraint_type === 'PRIMARY KEY') {
        // PK simples apenas — o schema não tem PK composta.
        continue;
      }
    }

    for (const fk of fkDetails) {
      const list = fkByTable.get(fk.table_name) ?? [];
      list.push({
        column: fk.column_name,
        refTable: fk.foreign_table_name,
        refColumn: fk.foreign_column_name,
      });
      fkByTable.set(fk.table_name, list);
    }

    // PK por tabela, via pg_index (precisa do índice primário, não da
    // constraint textual — evita ambiguidade com nomes).
    const { rows: pkRows } = await client.query<{ tablename: string; attname: string }>(
      `SELECT cls.relname AS tablename, att.attname
         FROM pg_index idx
         JOIN pg_class cls ON cls.oid = idx.indrelid
         JOIN pg_namespace n ON n.oid = cls.relnamespace
         JOIN pg_attribute att
           ON att.attrelid = idx.indrelid
          AND att.attnum = ANY (idx.indkey)
        WHERE n.nspname = 'public'
          AND idx.indisprimary
        ORDER BY cls.relname, att.attname`,
    );

    for (const row of pkRows) {
      const list = pkByTable.get(row.tablename) ?? [];
      list.push(row.attname);
      pkByTable.set(row.tablename, list);
    }

    // ------------------------------------------------------------- emitters
    const lines: string[] = [];
    lines.push('/**');
    lines.push(' * Tipos do banco — ARQUIVO GERADO. Não editar à mão.');
    lines.push(' *');
    lines.push(' * Gerado por `npm run db:types` a partir do Postgres em execução.');
    lines.push(' * Commitar junto das migrações: os tipos do cliente Supabase');
    lines.push(' * precisam refletir o schema real.');
    lines.push(' *');
    lines.push(' * @generated');
    lines.push(' */');
    lines.push('');
    lines.push('export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];');
    lines.push('');

    for (const [name, values] of [...enumMap.entries()].sort()) {
      lines.push(`export type ${name} = ${values.map((v) => JSON.stringify(v)).join(' | ')};`);
    }
    lines.push('');

    lines.push('export type Database = {');
    lines.push('  public: {');
    lines.push('    Tables: {');

    for (const [table, cols] of [...tableMap.entries()].sort()) {
      const pk = pkByTable.get(table) ?? [];
      const fks = fkByTable.get(table) ?? [];

      // Row: tipos com nulabilidade real.
      const rowFields = cols.map(
        (c) =>
          `        ${key(c.column_name)}: ${nullable(tsType(c.data_type, c.udt_name), c.is_nullable === 'YES')}`,
      );

      // Insert: coluna com DEFAULT é opcional; NOT NULL sem DEFAULT é obrigatória.
      const insertFields = cols.map((c) => {
        const type = nullable(tsType(c.data_type, c.udt_name), c.is_nullable === 'YES');
        const optional = c.column_default !== null ? '?' : '';
        return `        ${key(c.column_name)}${optional}: ${type}`;
      });

      // Update: tudo opcional.
      const updateFields = cols.map(
        (c) =>
          `        ${key(c.column_name)}?: ${nullable(tsType(c.data_type, c.udt_name), c.is_nullable === 'YES')}`,
      );

      /** Bloco de tipo com members separados por vírgula. */
      const block = (members: string[]): string[] =>
        members.length === 0 ? [] : [...members.map((m) => `${m},`), ''];

      const relationships = fks.map(
        (fk) =>
          `        {\n          foreignKeyName: "${table}_${fk.column}_fkey"\n          columns: ["${fk.column}"]\n          isOneToOne: false\n          referencedRelation: "${fk.refTable}"\n          referencedColumns: ["${fk.refColumn}"]\n        },`,
      );

      lines.push(`      ${key(table)}: {`);
      lines.push('        Row: {');
      lines.push(...block(rowFields));
      lines.push('        };');
      lines.push('        Insert: {');
      lines.push(...block(insertFields));
      lines.push('        };');
      lines.push('        Update: {');
      lines.push(...block(updateFields));
      lines.push('        };');
      lines.push('        Relationships: [');
      lines.push(...relationships);
      lines.push('        ];');
      lines.push('      };');
    }

    lines.push('    };');
    lines.push('    Views: Record<string, never>;');
    lines.push('    Functions: Record<string, never>;');
    lines.push('    Enums: {');
    for (const [name, values] of [...enumMap.entries()].sort()) {
      lines.push(`      ${key(name)}: ${values.map((v) => JSON.stringify(v)).join(' | ')}`);
    }
    lines.push('    };');
    lines.push('    CompositeTypes: Record<string, never>;');
    lines.push('  };');
    lines.push('};');
    lines.push('');

    const outPath = path.join(process.cwd(), 'src', 'lib', 'supabase', 'database.types.ts');
    writeFileSync(outPath, lines.join('\n'), 'utf8');

    console.log(`✓ Tipos gerados: ${outPath}`);
    console.log(`  ${tableMap.size} tabelas, ${enumMap.size} enums.`);
  } finally {
    await client.end();
  }
}

if (isMainModule(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error('✗ Falha ao gerar tipos:', error);
    process.exitCode = 1;
  });
}
