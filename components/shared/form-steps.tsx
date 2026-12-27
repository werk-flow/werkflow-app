import type { FormEventHandler, ReactNode } from 'react';

/** A short sequence above its form. Each label keeps its description when the steps stack. */
export function FormSteps({
  steps,
  current,
}: {
  steps: readonly { key: string; label: string; description: string }[];
  current: string;
}) {
  return (
    <ol className="flex flex-col gap-2 md:flex-row md:gap-4">
      {steps.map(({ key, label, description }, index) => (
        <li
          key={key}
          aria-current={key === current ? 'step' : undefined}
          className="min-w-0 flex-1 wrap-anywhere"
        >
          <p
            className={
              key === current ? 'text-action font-semibold text-primary-text' : 'text-action font-medium'
            }
          >
            {index + 1}. {label}
          </p>
          <p className="text-xs text-muted-foreground">{description}</p>
        </li>
      ))}
    </ol>
  );
}

export function FormStep({
  children,
  onSubmit,
}: {
  children: ReactNode;
  onSubmit: FormEventHandler<HTMLFormElement>;
}) {
  return (
    <form className="grid grid-cols-1 gap-4 md:gap-4.5" onSubmit={onSubmit}>
      {children}
    </form>
  );
}

/** The way back precedes the submit in reading, keyboard and visual order. */
export function FormStepActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-col justify-end gap-2 md:flex-row md:flex-wrap">{children}</div>;
}
