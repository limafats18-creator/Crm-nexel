import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';

/**
 * Cartão de indicador.
 *
 * `hint` sempre explica a base do número — um KPI sem contexto é ruído.
 */
export function StatCard({
  label,
  value,
  hint,
  tone = 'neutral',
  icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'neutral' | 'brand' | 'danger' | 'warning' | 'success';
  icon?: ReactNode;
}) {
  const tones = {
    neutral: 'text-text',
    brand: 'text-brand',
    danger: 'text-danger',
    warning: 'text-warning',
    success: 'text-success',
  } as const;

  return (
    <Card className="px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-text-muted">
          {label}
        </p>
        {icon ? <span className="text-text-subtle">{icon}</span> : null}
      </div>
      <p className={`tabular mt-2 font-display text-[28px] font-semibold leading-none ${tones[tone]}`}>
        {value}
      </p>
      {hint ? <p className="mt-2 text-[12px] text-text-subtle">{hint}</p> : null}
    </Card>
  );
}
