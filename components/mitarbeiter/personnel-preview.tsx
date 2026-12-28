import type { ReactNode, Ref } from 'react';
import { useRowPreview } from '@/components/shared/list-preview';
import { ListPreview } from '@/components/shared/list-rows';
import { PlainButton } from '@/components/ui/plain-button';
import { Badge } from '@/components/ui/badge';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import type { memberRow } from './members-table';
import type { personnelRows } from './personnel-records-section';

type Person = ReturnType<typeof memberRow> | ReturnType<typeof personnelRows>[number];
export type PersonPreview =
  | { id: string | undefined; choose: (id: string) => boolean; opener: Ref<HTMLButtonElement> }
  | undefined;

export function PreviewTrigger({
  row,
  preview,
  children,
}: {
  row: Person;
  preview: PersonPreview;
  children: ReactNode;
}) {
  if (!preview) return children;
  const selected = row.id === preview.id;
  return (
    <PlainButton
      ref={selected ? preview.opener : null}
      aria-label={`Vorschau: ${row.name}`}
      aria-pressed={selected}
      // The row around it opens the preview. On narrow screens the press lands on the row's cell, because
      // hydration can replace this button mid-press.
      className="block w-full truncate text-left max-2xl:pointer-events-none"
    >
      {children}
    </PlainButton>
  );
}

export function usePersonnelPreview(rows: Person[], query: string) {
  const { current: row, opener, preview: choose, close } = useRowPreview(rows, (person) => person.id, query);
  const preview = choose && { id: row?.id, opener, choose };
  const detail = row && (
    <ListPreview
      title={row.name}
      href={row.href}
      onClose={close}
      meta={
        'email' in row ? (
          <>
            <Badge variant="accent">{row.role}</Badge>
            {row.presence}
            {row.employment}
          </>
        ) : (
          <>
            {row.state}
            {row.access}
            {row.type}
          </>
        )
      }
    >
      {'email' in row ? (
        <>
          <span className="wrap-anywhere">{row.email}</span>
          {row.day}Beigetreten: {formatBerlin(row.joinedAt, 'date')}
        </>
      ) : (
        <>
          {row.number}
          Eintritt: {formatGermanDate(row.entryDate, { empty: '—' })}
          Austritt: {formatGermanDate(row.exitDate, { empty: '—' })}
        </>
      )}
    </ListPreview>
  );
  return { preview, detail };
}
