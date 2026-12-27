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
import { StaleRegion } from '@/components/shared/stale-region';
import { useLiveView } from '@/hooks/use-live-view';
import { useOptimisticList, type OptimisticList } from '@/hooks/use-optimistic-list';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { useServerAction } from '@/hooks/use-server-action';
import type { ActionFailure } from '@/lib/action-result';
import { readInBackground } from '@/lib/data/background-read-client';
import { saveCustomerNumber } from '@/lib/settings/customer-number-actions';
import type { AccountingCustomer } from '@/lib/settings/customer-number-read';
import {
  changedDetails,
  countryError,
  customerDetail,
  accountHolderLabel,
  type NumberDraft,
} from '@/lib/settings/customer-number';
import { DescriptionSkeleton } from './accounting-fields';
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
          // The gap between title and description: here no part of the description stands above the placeholder.
          <div className="pt-1">
            <DescriptionSkeleton />
            <Skeleton className="h-9" />
          </div>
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

function useNumberSearch(organizationId: string, search: string, enabled: boolean) {
  return useLiveView({
    // The reader rechecks membership and office access on every read.
    tables: [
      'clients',
      'employee_records',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
    enabled,
    resetKey: search,
    read: async ({ signal }) => {
      const result = await readInBackground('accounting-customers', { organizationId, search }, signal);
      return result.success
        ? { ok: true as const, data: { ...result, search } }
        : { ok: false as const, error: result.error };
    },
  });
}

export function useCustomerNumbers(
  organizationId: string,
  length: number | null,
  enabled: boolean,
): FormGroupProps {
  const [query, setQuery] = useState('');
  const search = query.trim();
  const live = useNumberSearch(organizationId, search, enabled);
  const data = live.data?.search === search ? live.data : undefined;
  // undefined before the first answer, null if even the first count failed.
  const [count, setCount] = useState<number | null>();
  const next = data?.numbered_count ?? count;
  if (next !== count) setCount(next);
  if (count === undefined && !data) {
    if (live.isLoading) return customerNumberSkeleton;
    setCount(null);
  }
  const message = 'Die Angaben konnten nicht geladen werden.';
  return {
    ...group,
    ...(typeof next === 'number' && { description: description(next) }),
    state: {
      kind: 'read',
      content: (
        <>
          <SearchInput
            aria-label={label}
            placeholder={label}
            value={query}
            onValueChange={setQuery}
            pending={live.isRefreshing}
          />
          {!live.data && !live.isLoading && (
            <SectionError
              title={describeFailure(live.error ?? 'load_failed', { load_failed: message }, message)}
              onRetry={live.replace}
            />
          )}
          {data && (search || live.isStale) && (
            <StaleRegion stale={live.isStale} onRetry={live.replace}>
              {data.rows.length ? (
                <NumberResults
                  rows={data.rows}
                  total={data.total}
                  length={length}
                  organizationId={organizationId}
                  invalidate={live.invalidate}
                  reload={live.refresh}
                />
              ) : (
                search && (
                  <EmptyState
                    title="Kein Kunde gefunden"
                    reason="Prüfe die Schreibweise."
                    onReset={() => setQuery('')}
                    resetLabel="Suche leeren"
                  />
                )
              )}
            </StaleRegion>
          )}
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

function NumberResults({
  rows,
  total,
  length,
  organizationId,
  invalidate,
  reload,
}: {
  rows: Row[];
  total: number;
  length: number | null;
  invalidate: () => void;
  organizationId: string;
  reload: () => void;
}) {
  const [customer, select] = useState<Row | null>(null);
  const [lastLength, setLastLength] = useState(length);
  if (length !== null && length !== lastLength) setLastLength(length);
  const list = useOptimisticList({
    items: rows,
    getId: (row) => row.client_id,
    placement: { strategy: 'no-inserts' },
  });
  const { attempt, run, isPending } = useNumberSave(list, () => {
    select(null);
    reload();
  });
  // Only an own save locks the rows until its read lands: a background read would swallow a press.
  const saving = list.items.some(({ isOptimistic }) => isOptimistic);
  async function save(draft: NumberDraft, refused: Refused) {
    if (!customer || length === null) return;
    invalidate();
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
          Die ersten {rows.length} von {total} Treffern. Suche mit der vollständigen Kundennummer.
        </p>
      )}
      <div className="divide-y">
        {list.items.map(({ item, isOptimistic }) => (
          <div key={item.client_id} role="group" aria-label={accountHolderLabel(item)}>
            <CustomerRow
              row={item}
              pending={isOptimistic}
              disabled={saving || length === null}
              open={() => select(item)}
            />
          </div>
        ))}
      </div>
      {customer && lastLength !== null && (
        <CustomerNumberDialog
          customer={customer}
          length={lastLength}
          mappingFailed={length === null}
          close={() => select(null)}
          save={save}
          pending={isPending}
        />
      )}
    </>
  );
}

function CustomerRow({
  row,
  pending,
  disabled,
  open,
}: {
  row: Row;
  pending: boolean;
  disabled: boolean;
  open: () => void;
}) {
  const { account, documents } = row;
  return (
    <ListResultRow
      title={row.name}
      pending={pending}
      meta={
        <>
          {customerDetail(row) && <span>{customerDetail(row)}</span>}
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
      {row.ambiguous ? (
        <p className="pb-3 text-sm">Vergib zuerst eine eindeutige Kundennummer unter Kunden.</p>
      ) : (
        <div className="pb-3">
          <Button type="button" variant="outline" size="sm" disabled={pending || disabled} onClick={open}>
            {account ? 'Ändern' : 'Nummer eintragen'}
          </Button>
        </div>
      )}
    </ListResultRow>
  );
}
