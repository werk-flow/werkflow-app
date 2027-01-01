import { Pencil } from 'lucide-react';
import type { ReactElement } from 'react';
import type { MetadataField } from '@/components/shared/metadata-section';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PlainButton } from '@/components/ui/plain-button';
import { Skeleton } from '@/components/ui/skeleton';

export const COMPACT_FIELDS = 'grid gap-1.5 text-action leading-normal wrap-anywhere';

type FactPlaceholder = { skeleton?: ReactElement };

/** A label the narrow column shortens. Assistive technology reads the full word. */
function ShortFieldLabel({ label, short }: { label: string; short: string }) {
  return (
    <>
      <span aria-hidden>{short}</span>
      <span className="sr-only">{label}</span>
    </>
  );
}

export function MetadataValueRow({
  field,
  compact,
  loading,
  isEditable,
  preload,
  isPending,
  onStartEditing,
}: {
  field: MetadataField & FactPlaceholder;
  compact: boolean;
  loading: boolean;
  isEditable: boolean;
  preload?: (() => void) | undefined;
  isPending?: boolean;
  onStartEditing?: () => void;
}) {
  const canEdit = isEditable && !!field.editableConfig;
  const Term = compact ? 'dt' : 'span';
  const Value = compact ? 'dd' : 'div';
  return (
    <div
      className={compact ? 'grid min-w-0 gap-3' : 'group grid min-w-0 gap-0.5'}
      style={compact ? { gridTemplateColumns: '96px minmax(0, 1fr)' } : undefined}
      role={compact ? undefined : 'group'}
      aria-label={compact ? undefined : field.label}
    >
      <Term className={compact ? 'text-muted-foreground' : 'text-xs font-medium text-muted-foreground'}>
        {compact && field.shortLabel ? <ShortFieldLabel {...field} short={field.shortLabel} /> : field.label}
      </Term>
      <Value className={compact ? 'flex min-w-0 items-start gap-1.5' : 'flex min-w-0 items-center gap-1.5'}>
        {loading ? (
          (field.skeleton ?? <Skeleton className="h-3 w-3/4 self-center" />)
        ) : (
          <span className={compact ? 'min-w-0 flex-1' : 'min-w-0 break-words text-sm'}>
            {compact && field.value === '' ? '—' : (field.value ?? '—')}
          </span>
        )}
        {loading && canEdit && <span className={`${FIELD_WORKER_TARGET_CLASS} -my-px size-5 shrink-0`} />}
        {!loading && canEdit && (
          <PlainButton
            type="button"
            onPointerEnter={preload}
            onPointerDown={preload}
            onFocus={preload}
            onClick={() => {
              preload?.();
              onStartEditing?.();
            }}
            aria-label={`${field.label} bearbeiten`}
            disabled={isPending}
            className={
              compact
                ? '-my-px flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground'
                : 'shrink-0 rounded-sm p-0.5 text-muted-foreground opacity-100 transition-opacity hover:text-foreground focus-control disabled:pointer-events-none disabled:opacity-40 sm:[@media(hover:hover)_and_(pointer:fine)]:opacity-0 sm:group-hover:opacity-100'
            }
          >
            <Pencil className={compact ? 'size-3.5' : 'size-3'} />
          </PlainButton>
        )}
      </Value>
    </div>
  );
}

/** Compact facts to read. A `MetadataSection` brings the editors of every field type with it. */
export function MetadataFacts({
  fields,
  loading = false,
}: {
  fields: readonly ({ label: string; value: string } & FactPlaceholder)[];
  loading?: boolean;
}) {
  return (
    <dl className={COMPACT_FIELDS}>
      {fields.map((field) => (
        <MetadataValueRow key={field.label} field={field} compact loading={loading} isEditable={false} />
      ))}
    </dl>
  );
}
