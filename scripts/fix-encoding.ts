/**
 * Repara arquivos cujo UTF-8 foi corrompido por leitura/escrita em CP1252.
 *
 * Como happened: PowerShell 5.1 `Get-Content` lê sem BOM usando o código de
 * página do sistema (CP1252) e `Set-Content -Encoding utf8` regrava em UTF-8.
 * Cada byte original virou um caractere CP1252, depois foi gravado em UTF-8.
 *
 * Reversão:
 *   1. lê o arquivo como UTF-8  →得到 a string corrompida (S1)
 *   2. codifica S1 de volta para bytes CP1252 → bytes originais (B)
 *   3. decodifica B como UTF-8 → texto original
 *
 * Uso: npx tsx scripts/fix-encoding.ts <arquivo...>
 */

import { readFileSync, writeFileSync } from 'node:fs';

/** Tabela reversa CP1252 para o intervalo 0x80–0x9F (o resto é Latin-1). */
const CP1252_REVERSE: Record<string, number> = {
  '€': 0x80,
  '‚': 0x82,
  'ƒ': 0x83,
  '„': 0x84,
  '…': 0x85,
  '†': 0x86,
  '‡': 0x87,
  'ˆ': 0x88,
  '‰': 0x89,
  'Š': 0x8a,
  '‹': 0x8b,
  'Œ': 0x8c,
  'Ž': 0x8e,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  '˜': 0x98,
  '™': 0x99,
  'š': 0x9a,
  '›': 0x9b,
  'œ': 0x9c,
  'ž': 0x9e,
  'Ÿ': 0x9f,
};

function cp1252Encode(text: string): Buffer {
  const bytes: number[] = [];
  for (const char of text) {
    const special = CP1252_REVERSE[char];
    if (special !== undefined) {
      bytes.push(special);
      continue;
    }
    const code = char.codePointAt(0)!;
    if (code > 0xff) {
      throw new Error(
        `Caractere não representável em CP1252 (U+${code.toString(16).toUpperCase()}): "${char}"`,
      );
    }
    bytes.push(code);
  }
  return Buffer.from(bytes);
}

function repair(filePath: string): { changed: boolean; before: number; after: number } {
  const raw = readFileSync(filePath);

  // O PowerShell 5.1 grava com BOM (U+FEFF). O BOM não faz parte do conteúdo
  // original e não temrepresentation em CP1252 — removemos antes de converter.
  let bytes = raw;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    bytes = bytes.subarray(3);
  }

  const corrupted = bytes.toString('utf8');

  // Detecta o padrão "Ã" seguido de caractere Latin-1 — sinal de mojibake.
  const looksCorrupted = /Ã[¡-¿]|â€|Â[^\x00-\x7F]/.test(corrupted);
  if (!looksCorrupted) {
    return { changed: false, before: raw.length, after: raw.length };
  }

  const original = cp1252Encode(corrupted).toString('utf8');
  writeFileSync(filePath, original, 'utf8');
  return { changed: true, before: raw.length, after: Buffer.byteLength(original, 'utf8') };
}

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Uso: npx tsx scripts/fix-encoding.ts <arquivo...>');
  process.exit(1);
}

for (const file of files) {
  try {
    const result = repair(file);
    console.log(
      result.changed
        ? `REPARADO  ${file}  (${result.before} -> ${result.after} bytes)`
        : `OK        ${file}  (sem mojibake)`,
    );
  } catch (error) {
    console.error(`ERRO      ${file}: ${(error as Error).message}`);
  }
}
