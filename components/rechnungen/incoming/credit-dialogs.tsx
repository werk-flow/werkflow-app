import { useState } from 'react';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Skeleton } from '@/components/ui/skeleton';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useFormDraft } from '@/hooks/use-form-draft';
import { formatScreenEuroCents as euro } from '@/lib/document-rendering/format';
import { readApprovedNotes, type CreditIntent } from '@/lib/incoming-invoices/credit-actions';
import { creditError, type creditProposal } from '@/lib/incoming-invoices/credit-copy';
import type { ApprovedNote, OpenCredit } from '@/lib/incoming-invoices/credit-reads';
import { centsToEuroInput, parseEuroCents } from '@/lib/price-catalog/money';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate } from '@/lib/utils';

type CreditOpening =
  | {
      kind: 'expect';
      invoiceId: string;
      version: number;
      gross: number;
      proposal: NonNullable<ReturnType<typeof creditProposal>>;
    }
  | { kind: 'giveUp' | 'assign'; credit: OpenCredit; notes?: ApprovedNote[] | null };

export function useCreditOpening(organizationId: string) {
  const [opened, setOpened] = useState<CreditOpening | null>(null);
  async function open(snapshot: CreditOpening) {
    setOpened(snapshot);
    if (snapshot.kind !== 'assign') return;
    const expectedId = snapshot.credit.expected_credit_id;
    const result = await readApprovedNotes({ organizationId, expectedId }).catch(() => null);
    const notes = result?.success ? result.notes : null;
    setOpened((current) => (current === snapshot ? { ...snapshot, notes } : current));
  }
  return {
    opened,
    open: (snapshot: CreditOpening) => void open(snapshot),
    dismiss: () => setOpened(null),
    retry: () => {
      if (opened?.kind === 'assign') void open({ kind: 'assign', credit: opened.credit });
    },
  };
}
type Props = {
  opened: CreditOpening;
  previous: CreditIntent | null;
  retry: () => void;
  pending: boolean;
  error: string | null;
  close: () => void;
  submit: (intent: CreditIntent) => void;
};
const amountId = 'expected-amount';
const reasonId = 'credit-reason';
const noteId = 'approved-note';
function useCreditForm({ opened, previous, submit }: Props) {
  const proposal = opened.kind === 'expect' ? opened.proposal : null;
  const choosing = opened.kind === 'assign';
  const expectedId = opened.kind === 'expect' ? '' : opened.credit.expected_credit_id;
  const notes = opened.kind === 'assign' ? opened.notes : undefined;
  const prior =
    previous &&
    previous.kind === opened.kind &&
    (previous.kind === 'expect' || previous.expectedId === expectedId)
      ? previous
      : null;
  const { draft, edit } = useFormDraft(() => ({
    amount: centsToEuroInput(prior?.kind === 'expect' ? prior.gross : (proposal?.gross ?? null)),
    reason: prior && 'reason' in prior ? prior.reason : (proposal?.reason ?? ''),
    selected: prior?.kind === 'assign' ? prior.noteId : '',
  }));
  const [checked, check] = useState(false);
  const note = notes?.find((n) => n.id === draft.selected);
  const gross = parseEuroCents(draft.amount, Number.MAX_SAFE_INTEGER);
  const invalidAmount = proposal && !gross ? 'Gib einen Betrag über 0,00 € ein.' : undefined;
  const invalidReason = !choosing && !draft.reason.trim() ? creditError('reason_required') : undefined;
  const missing = choosing && !note ? 'Wähle eine Gutschrift.' : undefined;
  function confirm() {
    check(true);
    if (focusFirstInvalidField({ [amountId]: invalidAmount, [reasonId]: invalidReason, [noteId]: missing }))
      return;
    const reason = draft.reason.trim();
    if (opened.kind === 'expect') {
      if (gross)
        submit({ kind: 'expect', invoiceId: opened.invoiceId, version: opened.version, gross, reason });
      return;
    }
    const base = { invoiceId: opened.credit.supplier_invoice_id, expectedId, open: opened.credit.open_cents };
    if (opened.kind === 'giveUp') submit({ ...base, kind: 'giveUp', reason });
    else if (note)
      submit({
        ...base,
        kind: 'assign',
        approve: false,
        noteId: note.id,
        version: note.version,
        covered: note.covered_cents,
        setOff: note.set_off_cents,
      });
  }
  return {
    proposal:
      prior && proposal
        ? { ...proposal, description: proposal.title + '. ' + proposal.description }
        : proposal,
    choosing,
    notes,
    note,
    checked,
    check,
    draft,
    edit,
    missing,
    invalidAmount,
    invalidReason,
    confirm,
  };
}
function noteLabel(n: ApprovedNote) {
  return [n.invoice_number, n.issue_date && formatGermanDate(n.issue_date), euro(n.unassigned_cents)]
    .filter(Boolean)
    .join(' · ');
}
function creditFields(form: ReturnType<typeof useCreditForm>, pending: boolean) {
  const { proposal, choosing, notes, note, checked, check, draft, edit } = form;
  const { missing, invalidAmount, invalidReason } = form;
  return choosing ? (
    <Field
      density="form"
      label="Gutschrift"
      htmlFor={noteId}
      required
      error={checked ? missing : undefined}
      description={
        note
          ? euro(note.covered_cents) +
            ' werden zugeordnet, ' +
            euro(note.set_off_cents) +
            ' mit der Rechnung verrechnet.'
          : undefined
      }
    >
      {notes ? (
        <SearchableSelect
          id={noteId}
          disabled={pending}
          value={note?.id ?? ''}
          onChange={(selected) => edit({ selected })}
          placeholder="Gutschrift wählen…"
          searchPlaceholder="Nummer suchen…"
          emptyMessage="Keine passende Gutschrift gefunden"
          options={notes.map((n) => ({ value: n.id, label: noteLabel(n) }))}
        />
      ) : (
        // A skeleton, not a disabled select: the dialog then starts on itself instead of on „Abbrechen“.
        <div role="status" aria-label="Gutschriften werden geladen">
          <Skeleton className="h-11 w-full md:h-9" />
        </div>
      )}
    </Field>
  ) : (
    <>
      {proposal && (
        <Field
          density="form"
          label="Erwartete Gutschrift, brutto"
          htmlFor={amountId}
          required
          description={proposal.description}
          error={checked ? invalidAmount : undefined}
        >
          <Input
            kind={AMOUNT_KIND}
            value={draft.amount}
            disabled={pending}
            onBlur={() => check(true)}
            onChange={(event) => edit({ amount: event.target.value })}
          />
        </Field>
      )}
      <Field
        density="form"
        label="Grund"
        htmlFor={reasonId}
        required
        error={checked ? invalidReason : undefined}
      >
        <Textarea
          value={draft.reason}
          disabled={pending}
          onBlur={() => check(true)}
          onChange={(event) => edit({ reason: event.target.value })}
        />
      </Field>
    </>
  );
}
export function CreditDialog(props: Props) {
  const { opened, pending, error, close } = props;
  const form = useCreditForm(props);
  const { proposal, choosing, notes, confirm } = form;
  const fields = creditFields(form, pending);
  const title = proposal
    ? 'Mit Gutschrift freigeben'
    : choosing
      ? 'Gutschrift zuordnen'
      : 'Nicht mehr erwarten';
  const description =
    opened.kind === 'expect'
      ? 'Die Rechnung über ' +
        euro(opened.gross) +
        ' wird freigegeben. WerkFlow merkt sich, welche Gutschrift noch kommen muss.'
      : euro(opened.credit.open_cents) + ' · ' + opened.credit.reason;
  return (
    <DialogLayout
      open
      onOpenChange={(value) => !value && close()}
      title={title}
      description={description}
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form:
          choosing && notes === null
            ? {
                kind: 'failed',
                message: 'Die Gutschriften konnten nicht geladen werden.',
                retry: props.retry,
              }
            : choosing && notes?.length === 0
              ? {
                  kind: 'empty',
                  empty: {
                    title: 'Keine passende Gutschrift',
                    reason: 'Für diesen Lieferanten ist keine freigegebene Gutschrift zum Zuordnen übrig.',
                    action: (
                      <Button asChild variant="outline">
                        <Link href="/rechnungen/eingang">Zum Eingang</Link>
                      </Button>
                    ),
                  },
                }
              : {
                  kind: 'ready',
                  onSubmit: confirm,
                  submit: {
                    label: proposal ? 'Freigeben' : choosing ? 'Zuordnen' : title,
                    pending,
                    disabled: choosing && !notes,
                  },
                  error,
                  sections: [{ fields }],
                },
      }}
    />
  );
}
