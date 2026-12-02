import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    include: ['tests/**/*.test.ts'],
    // Os testes de RLS/integração exigem Postgres. Sem DATABASE_URL eles são
    // pulados com aviso explícito — nunca "passam" sem verificar nada.
    passWithNoTests: false,
    setupFiles: ['./tests/setup.ts'],
    // Os testes E2E sobem HTTP; o timeout padrão do Vitest é curto demais
    // para o primeiro acesso (compilação do Next + handshake do banco).
    testTimeout: 60_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      include: ['src/lib/**/*.ts', 'src/features/**/*.{ts,tsx}'],
      exclude: ['src/lib/db/types.ts', '**/*.d.ts'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 75,
        statements: 80,
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
