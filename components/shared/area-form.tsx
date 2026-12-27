import type { ReactElement, ReactNode } from 'react';
import { AREA_COLUMN } from '@/components/shared/page-shell';
import { FormGroupBody, type FormGroupProps } from '@/components/shared/form-body';
import { SectionTitle } from '@/components/shared/section-title';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ErrorText } from '@/components/ui/error-text';
import { cn } from '@/lib/utils';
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
export function AreaFormGroup(props: Pick<FormGroupProps, 'title' | 'description' | 'state'>) {
  return (
    <div className="min-w-0 not-first:mt-7.5">
      <FormGroupBody primary={false} id={props.title} {...props} />
    </div>
  );
}

/** Independently acting rows have no shared submit or enclosing form. */
export function AreaReadGroup({
  children,
  ...heading
}: Pick<FormGroupProps, 'title' | 'description'> & { children: ReactNode }) {
  return <AreaFormGroup {...heading} state={{ kind: 'read', content: children }} />;
}

/** A named series with its effective dates and the status of each version. */
export function AreaVersionList(
  props:
    | { loading: true }
    | {
        label: string;
        title: ReactNode;
        versions: readonly { label: string; dates: string; status: ReactNode }[];
      },
) {
  if ('loading' in props)
    return (
      <div className="space-y-1">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-11 w-full" />
      </div>
    );
  return (
    <section className="space-y-1" aria-label={props.label}>
      <SectionTitle className="text-foreground wrap-anywhere">
        <span>{props.title}</span>
      </SectionTitle>
      <ul className="text-sm">
        {props.versions.map((row) => (
          <li key={row.label} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b py-2">
            <span>{row.label}</span>
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 text-muted-foreground">
              {row.dates}
              {row.status}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Short actions stay beside the value. Longer ones go below it on a phone. */
export function AreaActionRow(
  props: { stacked?: 'start' | 'center' } & (
    | { loading: true; action: string; quietAction?: string | undefined }
    | { loading?: false; title: string; detail: string; action: ReactNode }
  ),
) {
  return (
    <ListRow
      variant="result"
      className={
        props.stacked
          ? cn(
              'flex flex-col gap-x-4 gap-y-2 md:flex-row md:justify-between',
              props.stacked === 'center' && 'md:items-center',
            )
          : 'flex items-center justify-between gap-3'
      }
    >
      {props.loading ? (
        <div className="space-y-1">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-40" />
        </div>
      ) : (
        <div className="min-w-0 wrap-anywhere">
          <p className="text-sm font-semibold">{props.title}</p>
          <p className="text-action text-muted-foreground">{props.detail}</p>
        </div>
      )}
      {props.loading ? (
        <div className="flex flex-wrap gap-2 md:shrink-0">
          <ButtonSkeleton variant="outline" size="sm">
            {props.action}
          </ButtonSkeleton>
          {props.quietAction && (
            <ButtonSkeleton variant="ghost" size="sm">
              {props.quietAction}
            </ButtonSkeleton>
          )}
        </div>
      ) : (
        props.action
      )}
    </ListRow>
  );
}

/** A note and its action wrap together. A field sits above its two choices on a phone. */
export function AreaRowActions(
  props: { error: string | null } & (
    | { note: string; children: ReactElement }
    | { field: ReactElement; children: [ReactElement, ReactElement] }
  ),
) {
  return (
    <>
      {'note' in props ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-action text-muted-foreground">{props.note}</p>
          {props.children}
        </div>
      ) : (
        <div className="grid gap-2 md:flex">
          <div style={{ flex: '0 0 calc(var(--spacing) * 50)' }}>{props.field}</div>
          <div className="grid grid-cols-2 gap-2 md:flex md:h-9 md:items-center">{props.children}</div>
        </div>
      )}
      <ErrorText className="mt-2">{props.error}</ErrorText>
    </>
  );
}

/** Let variable copy reserve the lines it wraps onto, without displaying example data. */
export function AreaLoadingGroup({
  title,
  description,
  placeholder,
  summary,
  children,
  submit,
}: {
  title: string;
  description?: string;
  placeholder?: string;
  summary?: boolean;
  children: ReactElement;
  submit?: string;
}) {
  const fields = placeholder ? (
    <div className="space-y-1">
      <Skeleton className="text-action">
        <span className="invisible">{placeholder}</span>
      </Skeleton>
      {summary ? (
        <div className="space-y-5">
          <Skeleton className="h-5 w-48" />
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  ) : (
    children
  );
  const sections = [{ fields }];
  return (
    <AreaFormGroup
      title={title}
      {...(description && { description })}
      state={
        submit ? { kind: 'loading', sections, submit: { label: submit } } : { kind: 'loading', sections }
      }
    />
  );
}

export function AreaFieldSkeleton({ label, hint }: { label?: string; hint?: string }) {
  const control = <Skeleton className="h-11 w-full md:h-9" />;
  if (!label) return control;
  return (
    <Field
      density="form"
      label={label}
      required
      description={
        hint && (
          <span {...skeletonProps('block')}>
            <span className="invisible">{hint}</span>
          </span>
        )
      }
    >
      {control}
    </Field>
  );
}

export function AreaChoiceSkeleton({ labels }: { labels: readonly [string, string] }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {labels.map((label) => (
        <ButtonSkeleton key={label} variant="outline" className="w-full">
          {label}
        </ButtonSkeleton>
      ))}
    </div>
  );
}
