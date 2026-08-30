import type {
  InputHTMLAttributes,
  LabelHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

import { cn } from '../../lib/utils';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-9.5 w-full rounded-lg border border-line bg-panel-strong/70 px-3 text-sm text-ink transition-colors placeholder:text-dim hover:border-gold/35 focus:border-gold/60 focus:outline-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'w-full resize-y rounded-lg border border-line bg-panel-strong/70 px-3 py-2.5 text-sm leading-relaxed text-ink transition-colors placeholder:text-dim hover:border-gold/35 focus:border-gold/60 focus:outline-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'h-9.5 w-full rounded-lg border border-line bg-panel-strong/70 px-2.5 text-sm text-ink transition-colors hover:border-gold/35 focus:border-gold/60 focus:outline-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label className={cn('text-xs font-medium tracking-wide text-muted', className)} {...props} />
  );
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'gold' | 'green' | 'red';
  className?: string;
}) {
  const tones = {
    neutral: 'border-line bg-panel-strong/60 text-muted',
    gold: 'border-gold/40 bg-gold/10 text-gold',
    green: 'border-green/40 bg-green/10 text-green',
    red: 'border-red/40 bg-red/10 text-red',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={cn('animate-pulse rounded-lg bg-ink/[0.07]', className)} aria-hidden="true" />
  );
}

export function ErrorPanel({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-red/35 bg-red/10 p-4 text-sm text-red-200"
    >
      <p className="font-medium text-red">{message}</p>
      {children}
    </div>
  );
}
