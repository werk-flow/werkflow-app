'use client';

import { useMemo } from 'react';

import { CLIENT_FILTER_BUTTON } from '@/components/shared/client-filter-button';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-single-select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';

const ALL_CLIENTS = 'Alle Kunden';

/**
 * The customer filter of a list, as its button, the phone's sheet and the chip „Kunde: …“ draw it.
 * `listedName` is the customer's name in the rows, which is newer than the picker's after a rename.
 */
export function useClientFilter(
  clientId: string | null,
  listedName: string | undefined,
  onChange: (clientId: string | null) => void,
) {
  const known = useMemo(
    () => (clientId && listedName ? [{ value: clientId, label: listedName }] : []),
    [clientId, listedName],
  );
  const clients = useJobEntityOptions({ kind: 'clients' }, clientId ? [clientId] : [], known);
  const client =
    clientId &&
    (listedName ?? clients.options.find((option) => option.value === clientId)?.label ?? '1 Kunde');
  return {
    ...CLIENT_FILTER_BUTTON,
    value: client ?? CLIENT_FILTER_BUTTON.value,
    fields: (id: string) => (
      <Field label={CLIENT_FILTER_BUTTON.label} htmlFor={id}>
        <SearchableSelect
          options={clients.options}
          onSearchChange={clients.onSearchChange}
          loading={clients.loading}
          loadFailure={clients.loadFailure}
          onLoadMore={clients.onLoadMore}
          id={id}
          value={clientId ?? ''}
          onChange={(value) => onChange(value || null)}
          allowNone
          noneLabel={ALL_CLIENTS}
          placeholder={ALL_CLIENTS}
          readOnlyLabel={client || undefined}
          searchPlaceholder="Kunde suchen…"
        />
      </Field>
    ),
    ...(clientId && { clear: () => onChange(null) }),
  };
}
