import Link from 'next/link';
import { Card, CardBody } from '@/components/ui/card';

/**
 * Página de acesso negado.
 *
 * Não revela se a rota existe nem detalhes do recurso — apenas que o
 * perfil atual não pode acessá-la.
 */
export default function AccessDeniedPage() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <Card className="w-full max-w-md">
        <CardBody className="px-6 py-8 text-center">
          <p className="font-mono text-[12px] uppercase tracking-[0.14em] text-text-subtle">
            403
          </p>
          <h1 className="mt-3 font-display text-xl font-semibold tracking-tight">
            Acesso negado
          </h1>
          <p className="mt-2 text-[13px] leading-relaxed text-text-muted">
            Sua conta não possui permissão para acessar este recurso. Se você acredita que isso
            é um engano, solicite a um sócio da NEXEL.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex h-10 items-center rounded-md bg-brand px-4 text-sm font-semibold text-brand-ink transition-colors hover:bg-brand-muted"
          >
            Voltar ao início
          </Link>
        </CardBody>
      </Card>
    </main>
  );
}
