import type { ReactNode } from 'react';

/**
 * Estado vazio.
 *
 * Nunca mostra dado inventado para "preencher" a tela: ou informa que
 * não há registros, ou explica por que nada é visível (escopo de
 * permissão). Isso é consequência direta da condição 5 do briefing.
 */
export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      {icon ? <div className="text-text-subtle">{icon}</div> : null}
      <div>
        <p className="font-display text-[15px] font-semibold text-text">{title}</p>
        {description ? (
          <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-text-muted">
            {description}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
