import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Check, ChevronRight, MessageCircleQuestion, RotateCcw, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { RecordAction } from '@/components/shared/record-actions';
import { RecordNextStep, type RecordStep } from '@/components/shared/record-groups';
import { StaleRegion } from '@/components/shared/stale-region';
import { useBanner } from '@/components/ui/banner';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { useGroupRead } from '@/hooks/use-group-read';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { decideIncomingInvoice } from '@/lib/incoming-invoices/decision-actions';
import { incomingRecordHref } from '@/lib/incoming-invoices/list';
import { CreditStep, useInvoiceCredits, type CreditSource } from './credit-step';
import type { useSupplierPayments } from './payments';
import { useInvoiceReview } from './review-step';
import type { IncomingSnapshot } from '@/lib/incoming-invoices/record-read';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import type { InvoiceReversals } from '@/lib/incoming-invoices/reversal-read';
import {
  invoiceRefusalText,
  isReopeningRefusal,
  reopeningStep,
} from '@/lib/incoming-invoices/write-refusals';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { InvoiceDecisionDialog, invoiceReasons, type InvoiceReason } from './decision-dialog';
import { useSettledRead } from './use-settled-read';

const outcomes = {
  approve: 'freigegeben',
  dispute: 'als strittig markiert',
  reject: 'abgelehnt',
  reopen: 'wieder geöffnet',
};
const icons = { dispute: MessageCircleQuestion, reject: X, reopen: RotateCcw };

function invoiceDeadline(record: InvoiceRecord) {
  const due = record.values?.due_date;
  const day = record.values?.skonto_until;
  if (day)
    return (
      'Mit Skonto bis ' +
      formatGermanDate(day) +
      (due ? ', sonst fällig am ' + formatGermanDate(due) + '.' : '.')
    );
  const missing = record.reading?.findings.some((f) => f.code === 'skonto_terms');
  return [due && 'Fällig am ' + formatGermanDate(due) + '.', missing && 'Die Skontofrist fehlt noch.']
    .filter(Boolean)
    .join(' ');
}

function invoiceNextStep(
  record: InvoiceRecord,
  justDisputed: boolean,
  review: ReturnType<typeof useInvoiceReview>,
  approve: RecordAction,
  secondary: RecordAction[],
  advance: RecordAction,
): RecordStep | null {
  const { state, values, other_to_check_count: count, next_to_check_id: next } = record;
  if (review.assignment) return { title: 'Lieferant', content: review.assignment };
  if (review.form && (values || review.busy)) return review.step;
  if (state === 'approved' || state === 'rejected' || justDisputed)
    return next && count > 0
      ? {
          title: count === 1 ? 'Noch 1 Rechnung zu prüfen' : 'Noch ' + count + ' Rechnungen zu prüfen',
          action: advance,
        }
      : null;
  if (review.step) return { ...review.step, secondary };
  if (record.approval_refusal || !values) return null;
  if (state === 'disputed') {
    const event = record.history.findLast((item) => item.event_type === 'disputed');
    return {
      title: 'Klärung mit dem Lieferanten',
      detail:
        event &&
        [event.reason, event.actor_name, formatBerlin(event.created_at, 'date')].filter(Boolean).join(' · '),
      action: approve,
      secondary,
    };
  }
  const amount = values.gross_cents === null ? 'Rechnung' : formatScreenEuroCents(values.gross_cents);
  return {
    title: amount + ' prüfen und freigeben',
    detail: invoiceDeadline(record),
    action: approve,
    secondary,
  };
}

// These answers come before the attempt key is checked, so they say nothing about an earlier attempt.
const beforeAttempt = new Set([
  'not_authenticated',
  'no_active_org',
  'not_a_member',
  'not_authorized',
  'unexpected_error',
]);

type Attempt = { version: number; body: string; key: string };

function unconfirmedAfter(code: string, tried: Attempt, attempts: Attempt[]) {
  const earlier = attempts.some((item) => item.body === tried.body);
  const others = attempts.filter((item) => item.version === tried.version && item.body !== tried.body);
  return code === 'unconfirmed' || (earlier && beforeAttempt.has(code)) ? [...others, tried] : others;
}

type OpenReason = { decision: InvoiceReason; record: InvoiceRecord; reason: string };
type Saved = { version: number; decision: keyof typeof outcomes; at: number };

function useInvoiceWrite(
  { record, credits }: IncomingSnapshot & CreditSource,
  organizationId: string,
  savingDay: boolean,
  reopening: string | null,
) {
  const { showBanner } = useBanner();
  const task = usePendingTask();
  const { run, isPending } = task;
  const attempt = usePayloadAttemptKey();
  const settle = useSettleOnChange(record.version);
  const [opened, setOpened] = useState<OpenReason | null>(null);
  const [draft, setDraft] = useState<OpenReason | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<Attempt[]>([]);
  // Until a newer version arrives, the page offers no other change beside a lost answer.
  const waiting = unconfirmed.some((item) => item.version === record.version);
  const { saved, begin } = useDecisionVisit();
  const locked = isPending || savingDay;
  const credit = useInvoiceCredits(record, organizationId, task, locked, credits, begin);
  function decide(decision: keyof typeof outcomes, snapshot: InvoiceRecord, reason?: string) {
    if (locked) return;
    void run(async () => {
      const show = begin();
      setError(null);
      const payload = { organizationId, invoiceId: snapshot.id, version: snapshot.version, decision, reason };
      const body = JSON.stringify(payload);
      const attemptKey = unconfirmed.find((item) => item.body === body)?.key ?? attempt.keyFor(body);
      const since = settle.markChange();
      const result = await decideIncomingInvoice({ ...payload, attemptKey }).catch(() => null);
      if (!result?.success) {
        const code = result?.error ?? 'unconfirmed';
        const tried = { version: snapshot.version, body, key: attemptKey };
        setUnconfirmed(unconfirmedAfter(code, tried, unconfirmed));
        if (opened) setError(code);
        else showBanner({ variant: 'error', message: invoiceRefusalText(code) });
        return;
      }
      setUnconfirmed([]);
      attempt.settle();
      setOpened(null);
      setDraft(null);
      if (!show({ decision, version: result.version })) return;
      const number = snapshot.values?.invoice_number;
      if (record.version >= result.version || (await settle.confirmChange(since)))
        showBanner({
          variant: 'success',
          message: 'Die Rechnung ' + (number ? number + ' ' : '') + 'ist ' + outcomes[decision] + '.',
        });
    });
  }
  function open(decision: InvoiceReason) {
    setError(null);
    setOpened({ decision, record, reason: draft?.decision === decision ? draft.reason : '' });
    setDraft(null);
  }
  return {
    open,
    saved,
    locked,
    approve: () => decide('approve', record),
    unconfirmed: waiting,
    credit,
    approving: isPending && !opened && !credit.dialog && !credit.assigning,
    dialog: opened && (
      <InvoiceDecisionDialog
        decision={opened.decision}
        initialReason={opened.reason}
        pending={isPending}
        error={error}
        step={error && isReopeningRefusal(error) && !waiting ? reopening : null}
        close={() => setOpened(null)}
        review={(reason) => {
          setDraft({ ...opened, reason });
          setOpened(null);
        }}
        submit={(reason) => decide(opened.decision, opened.record, reason)}
      />
    ),
  };
}

function useNextInvoice(record: InvoiceRecord, saved: Saved | null, locked: boolean): RecordAction {
  const router = useRouter();
  const navigation = usePendingTask();
  function advance(event?: MouseEvent) {
    // A replacement button can start a fresh click count even under the same pointer.
    if (event?.detail && (event.detail > 1 || (saved && performance.now() - saved.at < 500))) return;
    const next = record.next_to_check_id;
    if (next)
      void navigation.run(async () => {
        router.push(incomingRecordHref(next));
        return untilPageLeaves();
      });
  }
  return {
    id: 'next',
    label: 'Nächste prüfen',
    icon: ChevronRight,
    pending: navigation.isPending,
    disabled: locked || navigation.isPending,
    onClick: advance,
  };
}
function secondaryDecisions(state: IncomingSnapshot['record']['state']): InvoiceReason[] {
  if (state === 'to_check') return ['dispute', 'reject'];
  return state === 'disputed' ? ['reject'] : [];
}
function useReopeningStep(
  source: CreditSource,
  payments: ReturnType<typeof useSupplierPayments>,
  reversals: InvoiceReversals | null,
) {
  const credits = useSettledRead(source.credits).answer;
  if (!reversals) return null;
  return reopeningStep(reversals, {
    // A failed read of the credits also shuts the assignments that stand below them.
    takeBack: !source.credits || !!credits,
    giveUp: Array.isArray(credits) && credits.length > 0,
    setOff: !!payments.settled.answer?.setOffCents,
  });
}
/** The database refuses to reopen a document with a credit or a set-off, so only its own answer allows it. */
function reopenable(state: IncomingSnapshot['record']['state'], reversals: InvoiceReversals | null) {
  return state === 'approved' ? !!reversals && !reversals.reopen_blocker : state !== 'to_check';
}
export function useInvoiceDecision(
  shown: IncomingSnapshot & CreditSource,
  organizationId: string,
  stale: ReturnType<typeof useGroupRead>['stale'],
  savingDay: boolean,
  linking: boolean,
  payments: ReturnType<typeof useSupplierPayments>,
  reversals: InvoiceReversals | null,
) {
  const { record } = shown;
  const reopening = useReopeningStep(shown, payments, reversals);
  const {
    open,
    saved,
    locked,
    credit,
    approving,
    unconfirmed,
    approve: submit,
    dialog,
  } = useInvoiceWrite(shown, organizationId, savingDay || linking || payments.locked, reopening);
  const review = useInvoiceReview(shown, organizationId, locked || stale.stale);
  const advance = useNextInvoice(record, saved, locked);
  function command(decision: InvoiceReason): RecordAction {
    return {
      id: decision,
      label: invoiceReasons[decision].label,
      icon: icons[decision],
      disabled: locked,
      onClick: () => open(decision),
    };
  }
  const approve = {
    id: 'approve',
    label: 'Freigeben',
    icon: Check,
    disabled: locked,
    pending: approving,
    onClick: submit,
  };
  const justDisputed =
    record.state === 'disputed' && saved?.decision === 'dispute' && record.version === saved.version;
  const secondary = secondaryDecisions(record.state).map(command);
  const available = !locked && !unconfirmed && !dialog && !review.form && !review.busy && !review.assignment;
  const pay =
    record.state === 'approved' &&
    !review.assignment &&
    !(saved?.decision === 'approve' && saved.version === record.version);
  const step = pay ? null : invoiceNextStep(record, justDisputed, review, approve, secondary, advance);
  const menu = reopenable(record.state, reversals) ? [command('reopen')] : [];
  if (review.action) menu.push(review.action);
  if (!step || justDisputed) menu.push(...secondary);
  return {
    tools: {
      menu: stale.stale || locked || review.busy || (review.form && record.values) ? [] : menu,
      ...(pay && !stale.stale && { next: { region: <>{payments.step(available)}</> } }),
      ...(step && {
        next: {
          region: (
            <StaleRegion {...stale}>
              {step.action === approve && (shown.comparison || shown.credits) ? (
                <CreditStep {...{ step, record, approve, secondary }} source={shown} control={credit} />
              ) : (
                <RecordNextStep step={step} />
              )}
            </StaleRegion>
          ),
        },
      }),
    },
    credit,
    creditLocked: locked || review.busy || !!review.form || !!review.assignment || stale.stale,
    dialog: dialog || credit.dialog,
    form: justDisputed && !record.values && !review.busy ? null : review.form,
    available,
    canEditDay: !review.form && !review.assignment && (!locked || savingDay),
  };
}

function useDecisionVisit() {
  const [saved, setSaved] = useState<Saved | null>(null);
  // A hidden Activity can receive the answer before or after Back reveals it.
  const visit = useRef(0);
  useLayoutEffect(
    () => () => {
      visit.current++;
      setSaved(null);
    },
    [],
  );
  /** Taken when a write starts. Its answer shows the saved decision only while that visit lasts. */
  function begin() {
    const started = visit.current;
    return (decided: Omit<Saved, 'at'>) => {
      if (started !== visit.current) return false;
      setSaved({ ...decided, at: performance.now() });
      return true;
    };
  }
  return { saved, begin };
}
