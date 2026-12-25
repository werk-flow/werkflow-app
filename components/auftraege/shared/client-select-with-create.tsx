'use client';

import { UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { SelectWithCreate } from '@/components/ui/select-with-create';
import type { SearchableSelectOption } from '@/components/ui/searchable-select';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { Client } from '@/lib/jobs/types';

// The create dialog with its duplicate review downloads when a form shows this
// picker, so a page that only lists work never carries it (`lab.office.cold-start`).
const lazyCreateClientDialog = lazyDialog<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onClientCreated: (client: Client) => void;
}>(() => import('@/components/kunden/create-client-dialog').then((mod) => mod.CreateClientDialog));

/** A customer the page already knows: identity and display fields only. */
export type ClientSelectItem = Pick<Client, 'id' | 'name'> & Partial<Pick<Client, 'email'>>;

interface ClientSelectWithCreateProps {
  /** The selected customer's name the page already holds, shown until the server answers. */
  selectedClient?: ClientSelectItem | null | undefined;
  value: string;
  /** Hands back the chosen customer's label with its id; `null` for „Kein Kunde“. */
  onValueChange: (value: string, client: ClientSelectItem | null) => void;
  /**
   * Draws the customer icon in the picker. The icon is imported here, not by the forms: imported by the
   * request and offer forms, it split the job page's script in two, one more request at the field
   * worker's cold start (`lab.field.cold-start`).
   */
  showIcon?: boolean;
  disabled?: boolean;
  id?: string | undefined;
  readOnly?: boolean | undefined;
  readOnlyLabel?: string | undefined;
}

export type DraftClientSelection = Pick<ClientSelectWithCreateProps, 'selectedClient' | 'onValueChange'>;

/** The draft outlives its tab's picker. Keep its label while the new picker reads the selection. */
export function useDraftClient(
  defaultClient: ClientSelectItem | undefined,
  changeClient: (id: string) => void,
): DraftClientSelection {
  const [picked, setPicked] = useState<ClientSelectItem | null>(null);
  return {
    selectedClient: picked ?? defaultClient,
    onValueChange: (id, client) => {
      setPicked(client);
      changeClient(id);
    },
  };
}

function clientOption(client: ClientSelectItem): SearchableSelectOption {
  return {
    value: client.id,
    label: client.name,
    description: client.email || undefined,
  };
}

/**
 * The customer picker. It searches every customer of the organization on the
 * server one page at a time and never takes a preloaded list.
 */
export function ClientSelectWithCreate({
  selectedClient,
  value,
  onValueChange,
  showIcon = false,
  disabled,
  id,
  readOnly,
  readOnlyLabel,
}: ClientSelectWithCreateProps) {
  const known = selectedClient?.id === value ? selectedClient : undefined;
  const search = useJobEntityOptions(
    { kind: 'clients', purpose: 'customer-work' },
    value ? [value] : [],
    known ? [clientOption(known)] : undefined,
  );
  // After inline creation the last search page still predates the new customer.
  const retainedName =
    known && !search.options.some((option) => option.value === value) ? known.name : undefined;
  // A customer created in the dialog is chosen before any search returns it.
  const createdRef = useRef<SearchableSelectOption | null>(null);

  useEffect(() => {
    if (!readOnly) lazyCreateClientDialog.preload();
  }, [readOnly]);

  const handleValueChange = (nextValue: string) => {
    const option =
      search.options.find((entry) => entry.value === nextValue) ??
      (createdRef.current?.value === nextValue ? createdRef.current : undefined);
    onValueChange(nextValue, option ? { id: option.value, name: option.label } : null);
  };

  return (
    <SelectWithCreate
      icon={showIcon ? UserRound : undefined}
      id={id}
      items={search.options}
      getOption={(option) => option}
      onSearchChange={search.onSearchChange}
      loading={search.loading}
      loadFailure={search.loadFailure}
      onLoadMore={search.onLoadMore}
      value={value}
      onValueChange={handleValueChange}
      placeholder="Kein Kunde"
      searchPlaceholder="Kunde suchen…"
      emptyMessage="Kein Kunde gefunden"
      disabled={disabled}
      allowNone
      noneLabel="Kein Kunde"
      readOnly={readOnly}
      readOnlyLabel={readOnlyLabel ?? retainedName}
      createLabel="Neuen Kunden erstellen"
      renderCreateDialog={({ open, onOpenChange, onCreated }) => (
        <lazyCreateClientDialog.Dialog
          open={open}
          onOpenChange={onOpenChange}
          onClientCreated={(client) => {
            createdRef.current = clientOption(client);
            onCreated(createdRef.current);
          }}
        />
      )}
    />
  );
}
