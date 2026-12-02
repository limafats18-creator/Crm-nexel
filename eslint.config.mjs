import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    ignores: ['.next/**', 'node_modules/**', 'coverage/**', 'playwright-report/**', '.local/**'],
  },
  {
    rules: {
      // Server Components não devem importar nada marcado 'server-only' no client
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/server/**'],
              message:
                'Módulos em src/server/** são server-only. Use o DAL (@/lib/db) ou Server Actions.',
            },
          ],
        },
      ],
    },
  },
];

export default config;
