'use client';
import { useState } from 'react';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { FormGroupProps } from '@/components/shared/form-body';
import { ListResultRow } from '@/components/shared/list-rows';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { SearchInput } from '@/components/ui/search-input';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useClientRead } from '@/hooks/use-client-read';
import { useOptimisticList, type OptimisticList } from '@/hooks/use-optimistic-list';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { useServerAction } from '@/hooks/use-server-action';
import type { ActionFailure } from '@/lib/action-result';
import { readInBackground } from '@/lib/data/background-read-client';
import { saveCustomerNumber } from '@/lib/settings/customer-number-actions';
import type { AccountingCustomer } from '@/lib/settings/customer-number-read';
import { changedDetails, countryError, type NumberDraft } from '@/lib/settings/customer-number';
import { CustomerNumberDialog } from './customer-number-dialog';

const group = { id: 'debitorennummern', title: 'Debitorennummern' };
const label = 'Kunde oder Debitorennummer';
const failed = 'Die Angaben konnten nicht gespeichert werden. Versuche es erneut.';
const empty = 'Noch kein Kunde hat eine Nummer. Du kannst sie bei der ersten Übergabe vergeben.';

export const customerNumberSkeleton: FormGroupProps = {
  ...group,
  state: {
    kind: 'loading',
    sections: [
      {
        fields: (
          <>
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-9" />
          </>
        ),
      },
    ],
  },
};
function description(count: number): string {
  if (!count) return empty;
  return (
    (count === 1 ? 'Ein Kunde hat' : count + ' Kunden haben') +
    ' eine Nummer. Fehlt eine, fragt WerkFlow vor der Übergabe danach.'
  );
}

export function useCustomerNumbers(organizationId: string, length: number, enabled: boolean): FormGroupProps {
  const [query, setQuery] = useState('');
  const search = query.trim();
  const { data, loading, failure, reload } = useClientRead({
    enabled,
    deps: [organizationId, search],
    read: (signal) => readInBackground('accounting-customers', { organizationId, search }, signal),
    failureMessage: 'Die Angaben konnten nicht geladen werden.',
  });
  const [count, setCount] = useState<number>();
  if (data && data.numbered_count !== count) setCount(data.numbered_count);
  if (count === undefined && loading) return customerNumberSkeleton;
  return {
    ...group,
    ...(count !== undefined && { description: description(count) }),
    state: {
      kind: 'read',
      content: (
        <>
          <SearchInput
            aria-label={label}
            placeholder={label}
            value={query}
            onValueChange={setQuery}
            pending={loading}
          />
          {failure && <SectionError failure={failure} />}
          {search &&
            data &&
            !failure &&
            (data.rows.length ? (
              <CustomerResults
                rows={data.rows}
                total={data.total}
                length={length}
                organizationId={organizationId}
                reload={reload}
              />
            ) : (
              <EmptyState
                title="Kein Kunde gefunden"
                reason="Prüfe die Schreibweise."
                onReset={() => setQuery('')}
                resetLabel="Suche leeren"
              />
            ))}
        </>
      ),
    },
  };
}

type Row = AccountingCustomer & { submitted?: string };
type Request = Parameters<typeof saveCustomerNumber>[0];
type Refused = (message: string, field?: string) => void;

function saveFailure(result: Extract<Awaited<ReturnType<typeof saveCustomerNumber>>, ActionFailure>) {
  const owner = 'owner' in result ? result.owner : null;
  const message = describeFailure(
    result.error,
    {
      account_number_taken: owner
        ? 'Diese Nummer hat schon ' + owner + '.'
        : 'Diese Nummer ist schon vergeben.',
      invalid_country_code: countryError,
      account_numbers_used_up: 'Alle Debitorennummern sind vergeben. Sprich mit der Steuerberatung.',
      stale_version: 'Jemand hat die Angaben inzwischen geändert. Lade die Seite neu.',
    },
    failed,
  );
  const field =
    result.error === 'invalid_country_code'
      ? 'country_code'
      : result.error === 'account_number_taken'
        ? 'number'
        : undefined;
  return { message, field };
}

function useNumberSave(list: Pick<OptimisticList<Row>, 'update' | 'revert' | 'settle'>, onSaved: () => void) {
  const attempt = usePayloadAttemptKey();
  const { showBanner } = useBanner();
  const { isPending, run } = useServerAction(async (row: Row, input: Request, refused: Refused) => {
    const id = row.client_id;
    // Show the submitted draft beside the booked number. Only the next read replaces the latter.
    list.update(id, { ...row, submitted: input.number });
    try {
      const result = await saveCustomerNumber(input);
      if (!result.success) {
        const { message, field } = saveFailure(result);
        list.revert(id, message, (text) => refused(text, field));
        return;
      }
      attempt.settle();
      list.settle(id);
      onSaved();
      showBanner({ variant: 'success', message: 'Die Debitorennummer wurde gespeichert.' });
    } catch {
      list.revert(id, failed, refused);
    }
  });
  return { attempt, run, isPending };
}

function CustomerResults({
  rows,
  total,
  length,
  organizationId,
  reload,
}: {
  rows: Row[];
  total: number;
  length: number;
  organizationId: string;
  reload: () => void;
}) {
  const [customer, select] = useState<Row | null>(null);
  const list = useOptimisticList({
    items: rows,
    getId: (row) => row.client_id,
    placement: { strategy: 'no-inserts' },
  });
  const { attempt, run, isPending } = useNumberSave(list, () => {
    select(null);
    reload();
  });
  async function save(draft: NumberDraft, refused: Refused) {
    if (!customer) return;
    const payload = {
      organizationId,
      clientId: customer.client_id,
      version: customer.account?.version ?? 0,
      number: draft.number.trim(),
      details: changedDetails(customer, draft),
    };
    await run(customer, { ...payload, attemptKey: attempt.keyFor(JSON.stringify(payload)) }, refused);
  }
  return (
    <>
      {total > rows.length && (
        <p className="text-sm">
          Die ersten {rows.length} von {total} Treffern. Grenze die Suche weiter ein.
        </p>
      )}
      <div className="divide-y">
        {list.items.map(({ item, isOptimistic }) => (
          <CustomerRow key={item.client_id} row={item} pending={isOptimistic} open={() => select(item)} />
        ))}
      </div>
      {customer && (
        <CustomerNumberDialog
          customer={customer}
          length={length}
          close={() => select(null)}
          save={save}
          pending={isPending}
        />
      )}
    </>
  );
}

function CustomerRow({ row, pending, open }: { row: Row; pending: boolean; open: () => void }) {
  const { account, documents } = row;
  return (
    <ListResultRow
      title={row.name}
      pending={pending}
      meta={
        <>
          <span>{account ? 'Debitorennummer ' + account.account_number : 'Noch keine Debitorennummer'}</span>
          {documents > 0 && (
            <span>
              {documents} {documents === 1 ? 'Rechnung' : 'Rechnungen'} übergeben
            </span>
          )}
          {row.submitted && <span>Eingabe: {row.submitted}</span>}
        </>
      }
    >
      <div className="pb-3">
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={open}>
          {account ? 'Ändern' : 'Nummer eintragen'}
        </Button>
      </div>
    </ListResultRow>
  );
}
