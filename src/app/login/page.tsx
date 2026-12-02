import type { Metadata } from 'next';
import { LoginForm } from './login-form';

export const metadata: Metadata = {
  title: 'Entrar',
};

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1fr_minmax(420px,480px)]">
      {/* Painel de marca — oculto no mobile para dar lugar ao formulário. */}
      <section className="relative hidden flex-col justify-between overflow-hidden bg-surface p-10 lg:flex">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-[420px] w-[420px] rounded-full opacity-20 blur-3xl"
          style={{ background: 'radial-gradient(circle, var(--color-brand) 0%, transparent 65%)' }}
        />
        <div className="relative">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-md bg-brand text-sm font-bold text-brand-ink">
              N
            </span>
            <span className="font-display text-lg font-semibold tracking-tight">NEXEL</span>
          </div>
        </div>

        <div className="relative max-w-md">
          <h1 className="font-display text-[34px] font-semibold leading-[1.15] tracking-tight">
            O sistema operacional da agência.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-text-muted">
            Demandas, produção, arquivos, contratos e indicadores em um só lugar — com cada
            pessoa enxergando exatamente o que lhe compete.
          </p>
        </div>

        <p className="relative text-xs text-text-subtle">
          © {new Date().getFullYear()} NEXEL · Acesso restrito a equipe e clientes.
        </p>
      </section>

      {/* Formulário */}
      <section className="flex items-center justify-center bg-bg px-6 py-12 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-md bg-brand text-sm font-bold text-brand-ink">
                N
              </span>
              <span className="font-display text-lg font-semibold tracking-tight">NEXEL</span>
            </div>
          </div>

          <h2 className="font-display text-2xl font-semibold tracking-tight">Entrar</h2>
          <p className="mt-1.5 text-sm text-text-muted">
            Use o e-mail cadastrado para acessar a plataforma.
          </p>

          <div className="mt-8">
            <LoginForm />
          </div>
        </div>
      </section>
    </main>
  );
}
