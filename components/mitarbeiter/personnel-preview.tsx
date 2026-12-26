import { useRef, useState, type ReactNode, type Ref } from 'react';
import { useKeptRow } from '@/components/shared/list-preview';
import { ListPreview } from '@/components/shared/list-rows';
import { PlainButton } from '@/components/ui/plain-button';
import { Badge } from '@/components/ui/badge';
import { useMediaQuery } from '@/hooks/use-media-query';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import type { memberRow } from './members-table';
import type { personnelRows } from './personnel-records-section';

type Person = ReturnType<typeof memberRow> | ReturnType<typeof personnelRows>[number];
export type PersonPreview =
  | { id: string | undefined; choose: (id: string) => void; opener: Ref<HTMLButtonElement> }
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
      className="block w-full truncate text-left"
      onClick={(event) => {
        event.stopPropagation();
        preview.choose(row.id);
      }}
    >
      {children}
    </PlainButton>
  );
}

export function usePersonnelPreview(rows: Person[], query: string) {
  const narrow = useMediaQuery('(width < 96rem)');
  const scope = JSON.stringify([query, narrow]);
  const { current, choose } = useKeptRow(rows, (row) => row.id, scope);
  const [closed, setClosed] = useState<string>();
  if (closed !== undefined && closed !== scope) setClosed(undefined);
  const opener = useRef<HTMLButtonElement>(null);
  const row = narrow || closed === scope ? undefined : current;
  const preview = narrow
    ? undefined
    : {
        id: row?.id,
        opener,
        choose(id: string) {
          setClosed(undefined);
          choose(id);
        },
      };
  const close = () => {
    opener.current?.focus();
    setClosed(scope);
  };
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
