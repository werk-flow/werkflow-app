'use client';

import { FileText, Plus, Stamp } from 'lucide-react';

import { LoadingField } from '@/components/loading-states/loading-field';
import { FormBody } from '@/components/shared/form-body';
import { FormPair } from '@/components/shared/form-pair';
import { ToolsPlaceholder } from '@/components/shared/record-actions';
import { RecordFormFrame } from '@/components/shared/record-form-frame';
import { useRecordPreview } from '@/components/shared/record-navigation';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { INVOICES_CRUMB } from '@/lib/invoices/types';
import { DraftFact, DraftHalf, DraftLineFrame } from './invoice-draft-frame';
import { InvoiceWaitingSkeleton } from './invoice-waiting-skeleton';
import { InvoicePageSkeleton } from './invoices-skeleton';

const AMOUNTS = ['Menge', 'Einheit', 'Einzelpreis netto', 'USt.'];

/** A field whose help stands under it in every state. */
function HelpedField({ label, help }: { label: string; help: string }) {
  return (
    <LoadingField label={label}>
      <Skeleton className="h-11 md:h-9" />
      <p className="text-xs leading-normal text-muted-foreground">{help}</p>
    </LoadingField>
  );
}

function LoadingFacts() {
  return (
    <>
      <FormPair>
        <DraftFact label="Kunde">
          <Skeleton className="h-5 w-3/4" />
        </DraftFact>
        <DraftFact label="Rechnungsempfänger">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-5 w-3/4" />
        </DraftFact>
      </FormPair>
      <DraftFact label="Abrechnen für">
        <Skeleton className="h-5 w-3/4" />
      </DraftFact>
    </>
  );
}

/** Two lines, the catalog and the totals of a draft. */
function LoadingLines() {
  return (
    <>
      <ol className="grid gap-4 md:gap-4.5">
        {[0, 1].map((index) => (
          <DraftLineFrame
            key={index}
            index={index}
            name={<LoadingField label="Bezeichnung" />}
            remove={<Skeleton className="size-11 md:size-9" />}
            amounts={AMOUNTS.map((label) => (
              <LoadingField key={label} label={label} />
            ))}
            net={<Skeleton className="h-5 w-full" />}
          >
            <LoadingField label="Beschreibung" />
          </DraftLineFrame>
        ))}
      </ol>
      <Separator />
      <FormPair>
        <LoadingField label="Aus dem Katalog" />
        <LoadingField label="Leistung übernehmen" />
      </FormPair>
      <div className="ml-auto w-full max-w-sm space-y-1">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-6 w-full" />
      </div>
    </>
  );
}

function LoadingTerms() {
  return (
    <>
      <FormPair>
        <HelpedField label="Leistungsdatum" help="Bei einem Zeitraum der erste Tag." />
        <HelpedField label="Leistung bis" help="Nur bei einem Leistungszeitraum." />
      </FormPair>
      <DraftHalf>
        <LoadingField label="Zahlungsziel in Tagen" />
      </DraftHalf>
      <FormPair>
        <LoadingField label="Skonto in %" />
        <LoadingField label="Skontofrist in Tagen" />
      </FormPair>
      <FormPair>
        <LoadingField label="Bestellnummer des Kunden" />
        <HelpedField label="Referenz des Kunden" help="Zum Beispiel Kostenstelle oder Leitweg-ID." />
      </FormPair>
    </>
  );
}

/** A draft's form while its data or its script loads: the facts, two lines, the terms, the texts and the footer. */
export function InvoiceFormSkeleton() {
  return (
    <FormBody
      record={{
        back: INVOICES_CRUMB.href,
        steps: (
          <>
            <ButtonSkeleton variant="outline">
              <FileText className="size-4" />
              Vorschau
            </ButtonSkeleton>
            <ButtonSkeleton variant="outline">
              <Stamp className="size-4" />
              Ausstellen
            </ButtonSkeleton>
          </>
        ),
      }}
      state={{
        kind: 'loading',
        showSecondaryAction: true,
        sections: [
          { fields: <LoadingFacts /> },
          {
            title: 'Positionen',
            count: null,
            action: { label: 'Position hinzufügen', icon: Plus, outline: true, loading: true },
            fields: <LoadingLines />,
          },
          { title: 'Leistung und Zahlung', fields: <LoadingTerms /> },
          {
            title: 'Texte',
            fields: (
              <>
                {['Einleitung', 'Schlusstext'].map((label) => (
                  <LoadingField key={label} label={label}>
                    <Skeleton className="min-h-22 md:min-h-18.5" />
                  </LoadingField>
                ))}
              </>
            ),
          },
        ],
        submit: { label: 'Speichern' },
      }}
    />
  );
}

/** A draft's page while it loads. The control that opened it knows its title. */
function InvoiceDraftSkeleton({ title }: { title: string }) {
  return (
    <RecordFormFrame
      back={INVOICES_CRUMB}
      title={title}
      badges={<Skeleton className="h-5.5 w-16 rounded-full" />}
      details={[]}
      actions={<ToolsPlaceholder menu />}
    >
      <InvoiceFormSkeleton />
    </RecordFormFrame>
  );
}

/**
 * The invoice page while it loads: a draft's form or a waiting invoice where a control of the app opened one,
 * otherwise an issued invoice. An address opened directly does not say which it is.
 */
export function InvoiceLoading() {
  const preview = useRecordPreview();
  if (preview?.shape === 'form') return <InvoiceDraftSkeleton title={preview.title} />;
  return preview?.shape === 'waiting' ? <InvoiceWaitingSkeleton /> : <InvoicePageSkeleton />;
}
