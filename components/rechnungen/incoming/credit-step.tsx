import { Suspense, use, useEffect, useState } from 'react';
import { CheckCheck, ReceiptText } from 'lucide-react';
import { RecordNextStep, type RecordStep } from '@/components/shared/record-groups';
import type { RecordAction } from '@/components/shared/record-actions';
import { useBanner } from '@/components/ui/banner';
import type { usePendingTask } from '@/hooks/use-server-action';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { writeInvoiceCredit, type CreditIntent } from '@/lib/incoming-invoices/credit-actions';
import { creditEffect, creditError, creditProposal } from '@/lib/incoming-invoices/credit-copy';
import type { CreditRead, NoteMatches } from '@/lib/incoming-invoices/credit-reads';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { formatGermanDate } from '@/lib/utils';
import type { ComparisonRead } from './comparison';
import { CreditDialog, useCreditOpening } from './credit-dialogs';
import { ExpectedCredits } from './expected-credits';
import { approvedVersion, useCreditSettlement } from './use-credit-settlement';

export type CreditSource = {
  comparison?: ComparisonRead;
  credits?: CreditRead;
  canReopen?: Promise<boolean>;
};
type Match = NoteMatches['expected_credits'][number];
type Reviewed = { match: Match; credit: number; gross: number; version: number };

function successMessage(intent: CreditIntent) {
  if (intent.kind === 'expect')
    return 'Rechnung freigegeben, Gutschrift über ' + formatEuroCents(intent.gross) + ' vorgemerkt.';
  return intent.kind === 'assign' ? 'Gutschrift zugeordnet.' : 'Die Gutschrift wird nicht mehr erwartet.';
}
const requiresReview = [
  'expected_credit_changed',
  'open_amount_changed',
  'credit_note_used_up',
  'expected_credit_not_open',
  'expected_credit_not_found',
  'stale_version',
];
/** Offers no reopening before the credits are known: the database refuses it while one is expected or assigned. */
export function useReopening(record: InvoiceRecord, source: CreditSource['canReopen']) {
  const [settled, setSettled] = useState<{ source: typeof source; allowed: boolean } | null>(null);
  useEffect(() => {
    let current = true;
    void source?.then((allowed) => {
      if (current) setSettled({ source, allowed });
    });
    return () => {
      current = false;
    };
  }, [source]);
  if (record.state === 'approved') return settled?.source === source && !!settled?.allowed;
  return record.state !== 'to_check';
}
export function useInvoiceCredits(
  record: InvoiceRecord,
  organizationId: string,
  task: ReturnType<typeof usePendingTask>,
  locked: boolean,
  credits: CreditSource['credits'],
  beginApproval: () => (approved: { decision: 'approve'; version: number }) => boolean,
) {
  const { showBanner } = useBanner();
  const settle = useCreditSettlement(record.version, credits);
  const { opened, open, dismiss, retry } = useCreditOpening(organizationId);
  const [previous, retain] = useState<CreditIntent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keys] = useState(() => new Map<string, string>());
  const [selection, select] = useState('');
  const [reviewed, freeze] = useState<Reviewed | null>(null);
  const [active, setActive] = useState<CreditIntent | null>(null);
  const running = task.isPending && !opened ? active : null;
  const close = () => {
    dismiss();
    retain(null);
    setError(null);
  };
  function submit(intent: CreditIntent, review?: Reviewed) {
    if (locked) return;
    void task.run(async () => {
      setError(null);
      setActive(intent);
      if (review) freeze(review);
      const body = JSON.stringify(intent);
      const attemptKey = keys.get(body) ?? crypto.randomUUID();
      const since = settle.mark();
      const showApproved = beginApproval();
      const result = await writeInvoiceCredit({ ...intent, organizationId, attemptKey }).catch(() => null);

      const code = result?.success ? null : (result?.error ?? 'unconfirmed');
      if (code === 'unconfirmed') keys.set(body, attemptKey);
      else {
        keys.delete(body);
        freeze(null);
      }
      if (code) {
        setActive(null);
        const changed = requiresReview.includes(code);
        if (opened && !changed) setError(creditError(code));
        else {
          if (changed && opened) {
            dismiss();
            retain(intent);
          }
          if (changed && review) select(review.match.id);
          showBanner({ variant: 'error', message: creditError(code) });
        }
        return;
      }
      close();
      const version = approvedVersion(intent);
      const shown = version === null || showApproved({ decision: 'approve', version });
      if (shown && (await settle.confirm(intent, since)))
        showBanner({ variant: 'success', message: successMessage(intent) });
      setActive(null);
    });
  }
  return {
    open,
    submit,
    selection,
    select: (id: string) => {
      freeze(null);
      select(id);
    },
    reviewed,
    assigning: running?.kind === 'assign',
    settling: running && 'expectedId' in running ? running.expectedId : null,
    dialog: opened && (
      <CreditDialog {...{ opened, previous, retry, close, submit, error }} pending={task.isPending} />
    ),
  };
}

type Controller = ReturnType<typeof useInvoiceCredits>;
type Props = {
  source: CreditSource;
  record: InvoiceRecord;
  approve: RecordAction;
  secondary: RecordAction[];
  control: Controller;
  step: RecordStep;
};
function ProposedStep({ source, record, approve, secondary, control, step }: Props) {
  const comparison = source.comparison ? use(source.comparison) : null;
  const data = source.credits ? use(source.credits) : null;
  const day = record.values?.skonto_until;
  const fallback = <RecordNextStep step={step} />;
  const match =
    control.reviewed?.match ??
    (!data || Array.isArray(data)
      ? null
      : (data.expected_credits.find((row) => row.id === control.selection) ?? data.expected_credits[0]));
  const credit = control.reviewed?.credit ?? (data && !Array.isArray(data) ? data.credit_cents : null);
  const version = control.reviewed?.version ?? record.version;
  const gross = control.reviewed?.gross ?? record.values?.gross_cents;
  if (gross == null) return fallback;
  const proposal = creditProposal(comparison, gross, version);
  // A dispute keeps its reason in view. The comparison below still names the amount.
  const dispute = record.state === 'disputed' && step.kind !== 'loading' ? step : null;
  const common = { id: 'credit', disabled: 'disabled' in approve && Boolean(approve.disabled) };
  if (proposal)
    return (
      <RecordNextStep
        step={{
          title: dispute?.title ?? proposal.title,
          detail:
            dispute?.detail ??
            'Du kannst die Rechnung freigeben und dafür eine Gutschrift vormerken.' +
              (day ? ' Skonto bis ' + formatGermanDate(day) + '.' : ''),
          action: {
            ...common,
            icon: ReceiptText,
            label: 'Mit Gutschrift freigeben',
            onClick: () => control.open({ kind: 'expect', invoiceId: record.id, version, gross, proposal }),
          },
          secondary: [{ ...approve, label: 'Ohne Gutschrift freigeben' }, ...secondary],
        }}
      />
    );
  if (!match || credit == null) return fallback;
  return (
    <RecordNextStep
      step={{
        title: 'Gutschrift über ' + formatEuroCents(Math.abs(gross)) + ' prüfen und zuordnen',
        detail: creditEffect(match, credit),
        action: {
          ...common,
          icon: CheckCheck,
          label: 'Freigeben und zuordnen',
          pending: control.assigning,
          onClick: () =>
            control.submit(
              {
                kind: 'assign',
                invoiceId: match.supplier_invoice_id,
                expectedId: match.id,
                open: match.open_cents,
                covered: match.covered_cents,
                setOff: match.set_off_cents,
                noteId: record.id,
                version,
                approve: true,
              },
              { match, credit, gross, version },
            ),
        },
        secondary: [{ ...approve, label: 'Nur freigeben' }, ...secondary],
      }}
    />
  );
}
export function CreditStep(props: Props) {
  return (
    <Suspense
      fallback={
        <RecordNextStep
          step={{ kind: 'loading', action: props.approve, detail: true, secondary: props.secondary }}
        />
      }
    >
      <ProposedStep {...props} />
    </Suspense>
  );
}
export function creditSection(source: CreditSource, control: Controller, locked: boolean) {
  return source.credits
    ? { id: 'credits', region: <ExpectedCredits read={source.credits} control={control} locked={locked} /> }
    : null;
}
