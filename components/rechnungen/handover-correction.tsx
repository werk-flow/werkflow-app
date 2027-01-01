import { BookCheck, Pencil } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import type { RecordStep } from '@/components/shared/record-groups';
import { SectionError } from '@/components/ui/section-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import type { HandoverRead } from '@/lib/accounting/handover-read';
import { accountingMonthHref } from '@/lib/accounting/months';
import { HandoverChanges } from './handover-changes';
import { monthCloseMessages, useMonthClose } from './month-close';
import { useMonthPartner } from './month-partner';
import { monthState } from './month-record';
import { monthStep } from './month-findings';

const accounts = {
  id: 'settings',
  icon: BookCheck,
  label: 'Konten öffnen',
  href: '/einstellungen/buchhaltung',
};

function correctionSummary(changes: NonNullable<NonNullable<HandoverRead['correction']>['changes']>) {
  const count = changes.documents.length;
  const same = changes.unchanged_count;
  if (!count) {
    const what = [
      changes.partners.length && 'Kundendaten',
      Object.keys(changes.settings).length && 'Einstellungen',
    ]
      .filter(Boolean)
      .join(' und ');
    return what + ' ändern sich, die Belege bleiben gleich.';
  }
  const changed = count === 1 ? '1 Beleg ändert sich' : count + ' Belege ändern sich';
  return changed + (same === 0 ? '.' : same === 1 ? ', 1 bleibt gleich.' : ', ' + same + ' bleiben gleich.');
}

function correctionStep(batch: HandoverRead, review: boolean, retry: () => Promise<unknown>): RecordStep {
  const check = {
    id: 'review',
    icon: Pencil,
    label: 'Korrektur prüfen',
    href: accountingMonthHref(batch.period_from, batch.id) + '&korrektur=1',
  };
  const changed = batch.correction?.changes?.is_changed;
  const reason = '„' + batch.events.find((e) => e.state === 'rejected')?.reason + '“ ';
  const title = 'Übergabe korrigieren';
  if (!batch.correction)
    return {
      title,
      detail: reason,
      action: accounts,
      feedback: <SectionError title="Die Änderungen konnten nicht geladen werden." onRetry={retry} />,
    };
  const detail = changed
    ? 'Gegenüber der Übergabe hat sich etwas geändert. Prüfe jetzt die korrigierte Übergabe.'
    : review
      ? monthCloseMessages.unchanged
      : 'Ändere zuerst das Konto und prüfe dann die korrigierte Übergabe.';
  return {
    title,
    detail: reason + detail,
    action: changed ? check : accounts,
    secondary: [changed ? accounts : check],
  };
}

export function useHandoverCorrection(
  batch: HandoverRead,
  title: string,
  stale: boolean,
  feedback: ReactNode,
) {
  const review = useSearchParams().get('korrektur') === '1';
  const read = useGroupRead(batch.correction, batch.id);
  const failed = stale || (batch.state === 'rejected' && !batch.correction);
  const close = useMonthClose(
    batch.period_from.slice(0, 7),
    review && batch.state === 'rejected' ? read.shown : null,
    failed,
  );
  const preview = typeof close.shown === 'object' ? close.shown : null;
  const partner = useMonthPartner(preview);
  const changes = preview?.changes;
  if (!preview || !changes || preview.closeBlocker === 'unchanged')
    return {
      step: batch.state === 'rejected' ? correctionStep(batch, review, read.stale.onRetry) : null,
      dialog: partner.dialog,
    };
  const reason = '„' + batch.events.find((e) => e.state === 'rejected')?.reason + '“';
  const n = changes.documents.length;
  const summary = correctionSummary(changes) + ' Übergabe ' + batch.number + ' gilt danach als ersetzt.';
  const blocked = preview.closeBlocker;
  const retained = { ...read.stale, stale: failed };
  const step: RecordStep =
    blocked === 'accounting_export_blocked'
      ? {
          ...monthStep(preview, partner),
          feedback: <p className="text-sm wrap-anywhere">Grund der Ablehnung: {reason}</p>,
        }
      : blocked
        ? { title: monthCloseMessages[blocked], detail: reason }
        : (failed && !close.replay) || !close.step
          ? { title: 'Übergabe korrigieren', detail: reason }
          : {
              ...close.step,
              title: 'Korrigierte Übergabe abschließen',
              detail: summary + ' ' + reason,
              secondary: [accounts],
            };
  const explained: RecordStep =
    step.kind === 'loading'
      ? step
      : {
          ...step,
          feedback: (
            <>
              {step.feedback}
              {feedback}
            </>
          ),
        };
  const state = monthState(title, { ...close, step: explained }, retained, partner);
  if (state.kind !== 'ready') throw new Error('accounting_review_missing');
  const sections = [...(state.main ?? [])];
  if (changes.is_changed)
    sections.push({
      id: 'aenderungen',
      title: 'Das ändert sich gegenüber Übergabe ' + batch.number,
      count: n + changes.partners.length + Object.keys(changes.settings).length,
      state: {
        kind: 'ready',
        content: (
          <StaleRegion stale={retained.stale} onRetry={retained.onRetry} notice={null} className="divide-y">
            <HandoverChanges preview={preview} changes={changes} />
          </StaleRegion>
        ),
      },
    });
  return {
    state: { ...state, customer: 'Ersetzt Übergabe ' + batch.number, main: sections },
    dialog: partner.dialog,
  };
}
