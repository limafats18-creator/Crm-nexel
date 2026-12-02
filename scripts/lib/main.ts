/**
 * Detecção de "executado como entrypoint", cross-platform.
 *
 * No Windows, `import.meta.url` é `file:///C:/...` e `process.argv[1]` é
 * `C:\...` — comparar as strings diretamente falha. `fileURLToPath` normaliza
 * os dois para o mesmo formato.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function isMainModule(metaUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fileURLToPath(metaUrl) === path.resolve(entry);
  } catch {
    return false;
  }
}
