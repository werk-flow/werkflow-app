import { Suspense, use } from 'react';
import { Link2, X } from 'lucide-react';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ListResultRow } from '@/components/shared/list-rows';
import { RegionContent, Section, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { TextLink } from '@/components/ui/text-link';
import { useGroupRead } from '@/hooks/use-group-read';
import { formatScreenEuroCents as euro } from '@/lib/document-rendering/format';
import type { CreditRead, NoteMatches, OpenCredit } from '@/lib/incoming-invoices/credit-reads';
import { incomingRecordHref } from '@/lib/incoming-invoices/list';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { assignmentReversal } from '@/lib/incoming-invoices/reversal-copy';
import type { InvoiceReversals } from '@/lib/incoming-invoices/reversal-read';
import { formatBerlin } from '@/lib/utils';
import type { useInvoiceCredits } from './credit-step';
import {
  ReversalRow,
  reversalsFailed,
  reversalsFailure,
  type EntryMenu,
  type ReversalRead,
} from './reversal-row';

type Props = {
  record: InvoiceRecord;
  /** Undefined where no credit is left to decide on. Its assignments can still have a history. */
  read: CreditRead | undefined;
  history: ReversalRead;
  control: ReturnType<typeof useInvoiceCredits>;
  locked: boolean;
  menu: EntryMenu;
};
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

type Receipt = InvoiceReversals['assignments'][number];
/** What came for one expectation. Several expectations need their date and reason to be told apart. */
function Receipts({ rows, recordId, several, menu }: ReceiptsProps) {
  // Hidden while empty: the expectation above already says that nothing came.
  if (!rows.length) return null;
  return (
    <ul className="divide-y">
      {rows.map((row) => {
        const note = row.credit_note_id === recordId;
        const otherId = note ? row.supplier_invoice_id : row.credit_note_id;
        const number = (note ? row.invoice_number : row.credit_note_number) ?? 'ohne Nummer';
        return (
          <ReversalRow
            key={row.id}
            title={
              <TextLink href={incomingRecordHref(otherId)}>
                {note ? 'Rechnung' : 'Gutschrift'} {number} zugeordnet
              </TextLink>
            }
            cents={row.amount_cents}
            entry={row}
            reversal={row.reversal}
            note={several && `${title}: ${formatBerlin(row.expected_at, 'date')} · ${row.expected_reason}`}
            menu={menu}
            target={() => assignmentReversal(row, otherId)}
          />
        );
      })}
    </ul>
  );
}
type ReceiptsProps = { rows: Receipt[]; recordId: string; several: boolean; menu: EntryMenu };

function useCreditRows({ record, read, history }: Props) {
  const asked = useGroupRead(read ? use(read) : null);
  const answer = history ? use(history) : null;
  const entries = useGroupRead(answer, record.id);
  return {
    // A decided note asks for no more matches. The last ones say nothing about it.
    credits: read ? asked : null,
    receipts: entries.shown?.assignments ?? [],
    entries,
    current: !!answer,
  };
}

function creditFailures(
  { credits, entries }: ReturnType<typeof useCreditRows>,
  { approved, empty }: { approved: boolean; empty: boolean },
): RegionState | null {
  if (credits && !credits.shown)
    return {
      kind: 'failed',
      message: 'Die erwarteten Gutschriften konnten nicht geladen werden.',
      retry: credits.stale.onRetry,
    };
  // Before the approval the order links name the same failed read. An empty last read has no row to keep.
  return approved && (!entries.shown || (empty && entries.stale.stale))
    ? reversalsFailure(entries.stale.onRetry)
    : null;
}

/** The expectations of an invoice, or the one chosen for a note to approve. */
function shownCredits(shown: NoteMatches | OpenCredit[] | null, control: Props['control']) {
  const invoices = Array.isArray(shown) ? shown : null;
  const current = !shown || Array.isArray(shown) ? [] : shown.expected_credits;
  const reviewed = control.reviewed?.match;
  const matches =
    reviewed && !current.some((row) => row.id === reviewed.id) ? [...current, reviewed] : current;
  const selected = reviewed ?? matches.find((m) => m.id === control.selection) ?? matches[0];
  return { matches, selected, rows: invoices ?? (selected ? [selected] : []) };
}

function CreditRows(props: Props) {
  const { record, control, locked, menu } = props;
  const reads = useCreditRows(props);
  const { credits, receipts, entries, current } = reads;
  const { matches, selected, rows } = shownCredits(credits?.shown ?? null, control);
  const empty = !rows.length && !receipts.length;
  const failure = creditFailures(reads, { approved: record.state === 'approved', empty });
  const stale = credits?.stale.stale ? credits.stale : entries.stale;
  // Hidden while empty: nothing is expected, and nothing was ever assigned.
  if (empty && !failure && !credits?.stale.stale) return null;
  if (empty && failure) return <Section title={title} state={failure} />;

  const ids = rows.flatMap((row) => ('expected_credit_id' in row ? [row.expected_credit_id] : []));
  const group = {
    recordId: record.id,
    several: new Set([...ids, ...receipts.map((row) => row.expected_credit_id)]).size > 1,
    menu: current ? menu : null,
  };
  const single = ids.length === 1 && rows[0] && 'expected_credit_id' in rows[0] ? rows[0] : null;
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
      {matches.length <= 1 &&
        rows.map((row) => (
          <div key={'id' in row ? row.id : row.expected_credit_id}>
            {creditRow(row, control, locked, !!single)}
            {'expected_credit_id' in row && (
              <Receipts
                {...group}
                rows={receipts.filter((item) => item.expected_credit_id === row.expected_credit_id)}
              />
            )}
          </div>
        ))}
      <Receipts {...group} rows={receipts.filter((item) => !ids.includes(item.expected_credit_id))} />
      {failure && <RegionContent state={failure} />}
    </>
  );
  return (
    <StaleRegion {...stale} {...(stale === entries.stale && { notice: reversalsFailed })}>
      <Section
        title={title}
        {...(single && {
          action: {
            label,
            icon: Link2,
            disabled: locked,
            onClick: () => control.open({ kind: 'assign', credit: single }),
          },
        })}
        state={{ kind: 'ready', content }}
      />
    </StaleRegion>
  );
}
export function ExpectedCredits(props: Props) {
  return (
    <Suspense
      fallback={
        // Before the approval only a rare earlier assignment stands here without a credit to decide on.
        (props.read || props.record.state === 'approved') && (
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
        )
      }
    >
      <CreditRows {...props} />
    </Suspense>
  );
}
