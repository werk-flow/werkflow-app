import type { ReactNode } from 'react';
import { AREA_COLUMN } from '@/components/shared/page-shell';
import { FormGroupBody, type FormGroupProps } from '@/components/shared/form-body';
import { Field } from '@/components/ui/field';

/** Independently saved sections below the area's own persistent header. */
export function AreaForm({ description, children }: { description: string; children: ReactNode }) {
  return (
    <div data-pattern-region="results" style={AREA_COLUMN}>
      <div data-pattern="form">
        <div data-pattern-region="fields">
          <p className="text-action text-muted-foreground">{description}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

/** A short value stays beside its label. An error takes the full row underneath. */
export function AreaFieldRow({
  label,
  id,
  error,
  children,
}: {
  label: string;
  id: string;
  error?: string | false;
  children: ReactNode;
}) {
  return (
    <Field
      density="form"
      label={label}
      hideLabel
      htmlFor={id}
      required
      error={error}
      className="min-h-13 items-center py-1"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-sm wrap-anywhere">{label}</span>
        <div className="w-32 shrink-0 md:w-56">{children}</div>
      </div>
    </Field>
  );
}

/** The area has its own primary action. Each group saves with an outlined button. */
export function AreaFormGroup({
  title,
  description,
  state,
}: Pick<FormGroupProps, 'title' | 'description' | 'state'>) {
  return (
    <div className="min-w-0 not-first:mt-7.5">
      <FormGroupBody
        primary={false}
        id={title}
        title={title}
        description={
          description && (
            <span className="block" style={{ maxWidth: '72ch' }}>
              {description}
            </span>
          )
        }
        state={state}
      />
    </div>
  );
}
