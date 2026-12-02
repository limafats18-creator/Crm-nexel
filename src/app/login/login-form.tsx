'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { requestMagicLink, signInWithPassword, type AuthResult } from '@/app/actions/auth';
import { Button } from '@/components/ui/button';

/** Botão que mostra o estado de carregamento enquanto a Action roda. */
function SubmitButton({ children, pendingLabel }: { children: React.ReactNode; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" size="lg" className="w-full" disabled={pending}>
      {pending ? pendingLabel : children}
    </Button>
  );
}

function FieldError({ result }: { result: AuthResult | null }) {
  if (!result || result.ok) return null;
  return (
    <p
      role="alert"
      className="rounded-md border border-danger/30 bg-danger-bg px-3 py-2 text-[13px] text-danger"
    >
      {result.message}
    </p>
  );
}

function SuccessMessage({ result }: { result: AuthResult | null }) {
  if (!result?.ok) return null;
  return (
    <p
      role="status"
      className="rounded-md border border-success/30 bg-success-bg px-3 py-2 text-[13px] text-success"
    >
      {result.message}
    </p>
  );
}

export function LoginForm() {
  const [magicResult, magicAction] = useActionState<AuthResult | null, FormData>(
    requestMagicLink,
    null,
  );
  const [passwordResult, passwordAction] = useActionState<AuthResult | null, FormData>(
    signInWithPassword,
    null,
  );

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-base font-semibold text-text">Acessar com e-mail</h2>
          <p className="mt-1 text-[13px] text-text-muted">
            Enviamos um link de acesso para o seu e-mail cadastrado.
          </p>
        </div>

        <form action={magicAction} className="flex flex-col gap-3">
          <label htmlFor="magic-email" className="sr-only">
            E-mail
          </label>
          <input
            id="magic-email"
            name="email"
            type="email"
            required
            autoComplete="email"
            placeholder="voce@nexel.app"
            className="h-11 w-full rounded-md border border-border bg-surface-2 px-3 text-sm text-text placeholder:text-text-subtle focus:border-brand focus:outline-none"
          />
          <SubmitButton pendingLabel="Enviando…">Enviar link de acesso</SubmitButton>
          <FieldError result={magicResult} />
          <SuccessMessage result={magicResult} />
        </form>
      </section>

      <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-text-subtle">
        <span className="h-px flex-1 bg-border" />
        ou
        <span className="h-px flex-1 bg-border" />
      </div>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-base font-semibold text-text">Acessar com senha</h2>
          <p className="mt-1 text-[13px] text-text-muted">
            Para quem já definiu uma senha no primeiro acesso.
          </p>
        </div>

        <form action={passwordAction} className="flex flex-col gap-3">
          <label htmlFor="password-email" className="sr-only">
            E-mail
          </label>
          <input
            id="password-email"
            name="email"
            type="email"
            required
            autoComplete="email"
            placeholder="voce@nexel.app"
            className="h-11 w-full rounded-md border border-border bg-surface-2 px-3 text-sm text-text placeholder:text-text-subtle focus:border-brand focus:outline-none"
          />
          <label htmlFor="password" className="sr-only">
            Senha
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
            placeholder="••••••••"
            className="h-11 w-full rounded-md border border-border bg-surface-2 px-3 text-sm text-text placeholder:text-text-subtle focus:border-brand focus:outline-none"
          />
          <SubmitButton pendingLabel="Entrando…">Entrar</SubmitButton>
          <FieldError result={passwordResult} />
        </form>
      </section>
    </div>
  );
}
