import { Suspense, use } from 'react';
import { Link2, X } from 'lucide-react';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ListResultRow } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { useGroupRead } from '@/hooks/use-group-read';
import { formatEuroCents as euro } from '@/lib/document-rendering/format';
import type { CreditRead, NoteMatches, OpenCredit } from '@/lib/incoming-invoices/credit-reads';
import { formatBerlin } from '@/lib/utils';
import type { useInvoiceCredits } from './credit-step';

type Props = { read: CreditRead; control: ReturnType<typeof useInvoiceCredits>; locked: boolean };
const title = 'Erwartete Gutschrift';
const label = 'Gutschrift zuordnen';
type Credit = OpenCredit | NoteMatches['expected_credits'][number];
function detail(row: Credit) {
  const who = row.actor_name ? row.actor_name + ': ' : '';
  return formatBerlin(row.recorded_at, 'date') + ' · ' + who + row.reason;
}
function creditRow(row: Credit, control: Props['control'], locked: boolean, single: boolean) {
  const invoice = 'expected_credit_id' in row;
  const actions = invoice && (
    <RowActionsMenu
      disabled={locked}
      actions={[
        ...(!single
          ? [{ label, icon: <Link2 />, onSelect: () => control.open({ kind: 'assign', credit: row }) }]
          : []),
        {
          label: 'Nicht mehr erwarten',
          icon: <X />,
          onSelect: () => control.open({ kind: 'giveUp', credit: row }),
        },
      ]}
    />
  );
  return (
    <div role="group" aria-label={row.reason} key={invoice ? row.expected_credit_id : row.id}>
      <ListResultRow
        title={
          invoice
            ? row.received_cents
              ? 'Teilweise eingegangen'
              : 'Noch nicht eingegangen'
            : 'Zu Rechnung ' + (row.invoice_number ?? 'ohne Nummer')
        }
        status={<span className="font-semibold tabular-nums">{euro(row.open_cents)}</span>}
        meta={detail(row)}
        actions={actions}
        pending={invoice && control.settling === row.expected_credit_id}
      />
    </div>
  );
}
function CreditRows({ read, control, locked }: Props) {
  const { shown, stale } = useGroupRead(use(read));
  if (!shown)
    return (
      <Section
        title={title}
        state={{
          kind: 'failed',
          message: 'Die erwarteten Gutschriften konnten nicht geladen werden.',
          retry: stale.onRetry,
        }}
      />
    );
  const invoices = Array.isArray(shown) ? shown : null;
  const current = Array.isArray(shown) ? [] : shown.expected_credits;
  const reviewed = control.reviewed?.match;
  const matches =
    reviewed && !current.some((row) => row.id === reviewed.id) ? [...current, reviewed] : current;
  const selected = reviewed ?? matches.find((m) => m.id === control.selection) ?? matches[0];
  const rows = invoices ?? (selected ? [selected] : []);
  // Hidden while empty: no open expectation needs a decision.
  if (!rows.length && !stale.stale) return null;
  const assign = (credit: OpenCredit) => control.open({ kind: 'assign', credit });

  const single = invoices?.length === 1 ? invoices[0] : null;
  const content = (
    <>
      {matches.length > 1 && selected && (
        <Field label="Rechnung" htmlFor="credit-target" className="*:gap-1.5">
          <RadioGroup
            stacked="phone"
            disabled={locked}
            value={selected.id}
            onChange={control.select}
            options={matches.map((row) => {
              const m = row.id === selected.id ? selected : row;
              return {
                value: m.id,
                label: [m.invoice_number, euro(m.open_cents), detail(m)].filter(Boolean).join(' · '),
              };
            })}
          />
        </Field>
      )}
      {matches.length <= 1 && rows.map((row) => creditRow(row, control, locked, !!single))}
    </>
  );
  return (
    <StaleRegion {...stale}>
      <Section
        title={title}
        {...(single && { action: { label, icon: Link2, disabled: locked, onClick: () => assign(single) } })}
        state={{ kind: 'ready', content }}
      />
    </StaleRegion>
  );
}
export function ExpectedCredits(props: Props) {
  return (
    <Suspense
      fallback={
        <Section
          title={title}
          state={{
            kind: 'loading',
            skeleton: (
              <div role="status" aria-label="Gutschriften werden geladen">
                <ListResultSkeleton meta="Datum und Grund" />
              </div>
            ),
          }}
        />
      }
    >
      <CreditRows {...props} />
    </Suspense>
  );
}
