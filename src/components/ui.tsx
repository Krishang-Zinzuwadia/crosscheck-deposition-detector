'use client';

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { CaretRight } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'secondary' | 'quiet';

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    'h-11 px-5 text-[16px] font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:bg-accent/45',
  secondary:
    'h-9 px-3.5 text-[15px] font-medium border border-rule-strong text-ink hover:bg-hover hover:border-muted/60 disabled:text-muted',
  quiet:
    'h-9 px-2.5 text-[15px] font-medium text-ink-2 hover:bg-hover hover:text-ink disabled:text-muted',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', className, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-[5px] whitespace-nowrap transition-colors disabled:cursor-not-allowed',
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
});

/** Inline text button styled as a link. */
export function TextButton({
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={cn(
        'font-medium text-ink underline decoration-muted underline-offset-[3px] hover:decoration-ink disabled:cursor-not-allowed disabled:text-muted disabled:no-underline',
        className,
      )}
      {...props}
    />
  );
}

/** A native <details> section with a calm caret, used for optional detail. */
export function Disclosure({
  title,
  children,
  className,
}: {
  title: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={cn('group', className)}>
      <summary className="flex items-center gap-2 rounded-[3px] py-2.5 text-[15px] font-semibold text-ink-2 hover:text-ink">
        <CaretRight
          size={13}
          weight="bold"
          aria-hidden="true"
          className="shrink-0 text-muted transition-transform group-open:rotate-90"
        />
        {title}
      </summary>
      <div className="pb-4 pl-[21px]">{children}</div>
    </details>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent',
        className,
      )}
    />
  );
}
