'use client';
import { useHandoverCorrection } from './handover-correction';
import type { ReactElement } from 'react';
import { RecordPage } from '@/components/shared/record-page';
import { RecordNextStep, type RecordStep } from '@/components/shared/record-groups';
import { StaleRegion } from '@/components/shared/stale-region';
import { StatusPill } from '@/components/ui/badge';
import { ErrorText } from '@/components/ui/error-text';
import { TextLink } from '@/components/ui/text-link';
import { useGroupRead } from '@/hooks/use-group-read';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { HandoverRead } from '@/lib/accounting/handover-read';
import { ACCOUNTING_HANDOVER_LABELS, accountingMonthHref } from '@/lib/accounting/months';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { MONTHS_BACK } from './month-skeleton';
import { MonthControls, MonthDocuments } from './month-documents';
import { useHandoverAnswer } from './handover-answer';
import { useHandoverDownload } from './handover-download';
import { HandoverHistory } from './handover-history';

function handoverStep(
  batch: HandoverRead,
  answer: ReturnType<typeof useHandoverAnswer>,
  files: ReturnType<typeof useHandoverDownload>,
  feedback: ReactElement,
): RecordStep | null {
  if (batch.state === 'draft' && !batch.canDownload)
    return { title: 'Dateien an die Steuerberatung geben', secondary: [answer.handover], feedback };
  if (batch.state === 'draft')
    return {
      title: 'Dateien an die Steuerberatung geben',
      detail: 'Lade die Dateien herunter und schick sie deiner Steuerberatung.',
      action: files.downloaded ? answer.handover : files.action,
      secondary: [files.downloaded ? files.action : answer.handover],
      feedback,
    };
  if (batch.state === 'handed_over') {
    const sent = batch.events.find((e) => e.state === 'handed_over');
    return {
      title: 'Antwort der Steuerberatung eintragen',
      detail: `Übergeben am ${formatGermanDate(sent?.created_at, { empty: '—' })}. Hat sie die Dateien übernommen?`,
      action: answer.accept,
      secondary: batch.canDownload ? [answer.reject, files.action] : [answer.reject],
      feedback,
    };
  }
  return null;
}

type Retained = ReturnType<typeof useGroupRead<HandoverRead>>;
function savedGroups(batch: HandoverRead, stale: Retained['stale']) {
  const section = (content: ReactElement) => ({
    kind: 'ready' as const,
    content: (
      <StaleRegion stale={stale.stale} onRetry={stale.onRetry} notice={null} className="divide-y">
        {content}
      </StaleRegion>
    ),
  });
  return {
    facts: [{ id: 'summen', title: 'Kontrollsummen', state: section(<MonthControls preview={batch} />) }],
    continuation: [
      {
        id: 'belege',
        title: 'Belege',
        count: batch.documents.length,
        state: section(<MonthDocuments documents={batch.documents} />),
      },
    ],
    history: [{ id: 'verlauf', title: 'Verlauf', state: section(<HandoverHistory events={batch.events} />) }],
  };
}
function SavedHandover(props: {
  organizationId: string;
  batch: HandoverRead;
  title: string;
  stale: Retained['stale'];
}) {
  const { organizationId, batch, title, stale: read } = props;
  const label = `Übergabe ${batch.number}`;
  const files = useHandoverDownload(batch);
  const answer = useHandoverAnswer(organizationId, batch, title, read);
  const stale = { ...read, stale: read.stale || answer.unseen };
  const feedback = (
    <>
      <ErrorText>{answer.error}</ErrorText>
      <ErrorText>{files.error}</ErrorText>
    </>
  );
  // The review offers no download, so a handover without files is no news there. A failed one is.
  const correction = useHandoverCorrection(
    batch,
    title,
    stale.stale,
    <>
      <ErrorText>{answer.error}</ErrorText>
      <ErrorText>{batch.canDownload ? files.error : null}</ErrorText>
    </>,
  );
  const step = correction.step ?? handoverStep(batch, answer, files, feedback);
  const menu = [];
  if (batch.canDownload && batch.state !== 'draft' && batch.state !== 'handed_over') menu.push(files.action);
  if (batch.state !== 'handed_over' && answer.canReject) menu.push(answer.reject);
  const related = (link: NonNullable<HandoverRead['successor']>, text: string) => (
    <TextLink href={accountingMonthHref(batch.period_from, link.id)} prefetch={false}>
      {text} Übergabe {link.number}
    </TextLink>
  );
  return (
    <>
      <RecordPage
        variant="standard"
        back={MONTHS_BACK}
        number={correction.state ? title : `${title}, ${label}`}
        state={
          correction.state ?? {
            kind: 'ready',
            title,
            badges: (
              <StatusPill domain="accountingHandover" state={batch.state}>
                {ACCOUNTING_HANDOVER_LABELS[batch.state]}
              </StatusPill>
            ),
            customer: (
              <>
                {label}
                {batch.predecessor && <>, {related(batch.predecessor, 'ersetzt')}</>}
                {batch.successor && <> · {related(batch.successor, 'Ersetzt durch')}</>}
              </>
            ),
            menu: stale.stale ? [] : menu,
            ...savedGroups(batch, stale),
            ...((step || stale.stale || answer.error || files.error) && {
              next: {
                region: (
                  <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
                    {step && <RecordNextStep step={step} />}
                    {(!step || batch.state === 'rejected') && feedback}
                  </StaleRegion>
                ),
              },
            }),
          }
        }
      />
      {answer.dialog}
      {correction.dialog}
    </>
  );
}

export function HandoverRecord({
  organizationId,
  month,
  result,
}: {
  organizationId: string;
  month: string;
  result: HandoverRead | null;
}) {
  useRealtimeRouterRefresh({
    tables: [
      'invoices',
      'documents',
      'clients',
      'inventory_suppliers',
      'open_item_signals',
      'organization_members',
      'employee_records',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
      'profile_signals',
    ],
  });
  const { shown, stale } = useGroupRead(result, month);
  const title = formatBerlin(month + '-01', 'monthYear');
  if (!shown)
    return (
      <RecordPage
        variant="standard"
        back={MONTHS_BACK}
        number={title}
        state={{
          kind: 'failed',
          message: 'Der Monat konnte nicht geladen werden',
          detail: 'Bitte versuche es erneut.',
        }}
      />
    );
  return (
    <SavedHandover key={shown.id} organizationId={organizationId} batch={shown} stale={stale} title={title} />
  );
}
