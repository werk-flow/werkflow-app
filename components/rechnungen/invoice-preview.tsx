'use client';

import { useEffect, useRef } from 'react';

import { PreviewFacts } from '@/components/service/service-list-frame';
import { ListPreview } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { TextLink } from '@/components/ui/text-link';
import { useLiveView } from '@/hooks/use-live-view';
import { readInBackground } from '@/lib/data/background-read-client';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { serviceDates } from '@/lib/invoices/issued-terms';
import type { InvoicePreview as PreviewData } from '@/lib/invoices/preview-read';
import type { InvoiceListEntry } from '@/lib/invoices/types';
import { formatGermanDate } from '@/lib/utils';
import { InvoiceFactLink } from './invoice-fact-link';
import { billedQuantity } from './invoice-positions-table';
import { InvoiceStatusBadge } from './invoice-status-badge';
import { invoicePath, kindLabel, numberLabel, refersToLabel, useInvoiceOpening } from './invoices-list';

const waiting = <Skeleton className="h-5 w-32" />;

function PreviewPositions({
  entry,
  preview: { positions, positionTotal },
}: {
  entry: InvoiceListEntry;
  preview: PreviewData;
}) {
  const onOpen = useInvoiceOpening();
  if (!positionTotal)
    return (
      <Section
        title="Positionen"
        state={{
          kind: 'empty',
          empty: {
            size: 'compact',
            title: 'Noch keine Positionen',
            reason: 'Der Entwurf ist noch leer.',
            nextStep: 'Über „Öffnen“ trägst du die erste Position ein.',
          },
        }}
      />
    );
  return (
    <Section
      title="Positionen"
      count={positionTotal}
      state={{
        kind: 'ready',
        content: (
          <div className="grid gap-3 text-action">
            <ol className="divide-y">
              {positions.map((position, index) => (
                <li key={index} className="flex justify-between gap-4 py-2 first:pt-0">
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-semibold">{position.name}</p>
                    <p className="text-muted-foreground tabular-nums">{billedQuantity(position)}</p>
                  </div>
                  <span className="shrink-0 tabular-nums">{formatEuroCents(position.netCents)}</span>
                </li>
              ))}
            </ol>
            {positionTotal > positions.length && (
              <p>
                <TextLink href={invoicePath(entry)} onNavigate={() => onOpen(entry)}>
                  Alle {positionTotal} Positionen anzeigen
                </TextLink>
              </p>
            )}
          </div>
        ),
      }}
    />
  );
}

/** The row's own facts at once; dates, billed work and positions follow with one live read for this invoice. */
function InvoicePreviewDetails({ entry }: { entry: InvoiceListEntry }) {
  const view = useLiveView<PreviewData>({
    tables: [
      'invoices',
      'clients',
      'documents',
      'inventory_items',
      'jobs',
      'projects',
      'service_cases',
      // Who may read it, checked by the server with each read.
      'employee_records',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
    read: async ({ signal }) => {
      const result = await readInBackground('invoice-preview', { invoiceId: entry.id }, signal);
      return result.success ? { ok: true, data: result.preview } : { ok: false };
    },
    readKey: entry.updatedAt,
  });
  // A row with a newer change reads again and aborts the read before, so its amount never stands beside old positions.
  const { refresh } = view;
  const readFor = useRef(entry.updatedAt);
  useEffect(() => {
    if (readFor.current === entry.updatedAt) return;
    readFor.current = entry.updatedAt;
    void refresh();
  }, [entry.updatedAt, refresh]);
  const preview = view.data;
  // An issued invoice keeps the name it was issued to; the row knows only today's.
  const recipientName = preview ? preview.recipientName : entry.recipientName;
  const own = [
    ...(recipientName ? [{ id: 'recipient', label: 'Rechnung an', value: recipientName }] : []),
    { id: 'gross', label: 'Brutto', value: formatEuroCents(entry.grossCents) },
  ];
  if (!preview && !view.isLoading)
    return (
      <>
        <PreviewFacts facts={own} />
        <SectionError
          title="Rechnungsdaten und Positionen konnten nicht geladen werden"
          onRetry={view.replace}
        />
      </>
    );
  const read = [
    {
      id: 'issued',
      label: 'Rechnungsdatum',
      value: preview ? formatGermanDate(preview.issueDate, { empty: '—' }) : waiting,
    },
    { id: 'service', label: 'Leistung', value: preview ? serviceDates(preview) || '—' : waiting },
    {
      id: 'work',
      label: 'Abrechnen für',
      value: !preview ? (
        waiting
      ) : preview.work ? (
        <InvoiceFactLink kind="work" href={preview.work.href} label={preview.work.label} />
      ) : (
        <span className="text-muted-foreground">Ohne Bezug</span>
      ),
    },
  ];
  return (
    <StaleRegion stale={view.isStale} onRetry={view.replace} className="grid gap-6">
      <PreviewFacts facts={[...own, ...read]} />
      {preview ? (
        <PreviewPositions entry={entry} preview={preview} />
      ) : (
        <Section title="Positionen" count={null} state={{ kind: 'loading' }} />
      )}
    </StaleRegion>
  );
}

/** One invoice beside the list: for whom, how much, and what it bills. */
export default function InvoicePreview({ entry, onClose }: { entry: InvoiceListEntry; onClose: () => void }) {
  const onOpen = useInvoiceOpening();
  const words = [kindLabel(entry), refersToLabel(entry)].filter(Boolean).join(' · ');
  return (
    <ListPreview
      title={entry.clientName}
      number={numberLabel(entry)}
      href={invoicePath(entry)}
      onOpen={() => onOpen(entry)}
      onClose={onClose}
      meta={
        <>
          <InvoiceStatusBadge status={entry.status} submitted={entry.submitted} />
          {words && <span className="tabular-nums wrap-anywhere">{words}</span>}
        </>
      }
    >
      <InvoicePreviewDetails key={entry.id} entry={entry} />
    </ListPreview>
  );
}
