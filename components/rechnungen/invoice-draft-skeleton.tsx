'use client';

import { FileText, Plus, Stamp } from 'lucide-react';

import { FormLayout, FormPair } from '@/components/shared/form-layout';
import { useRecordPreview } from '@/components/shared/record-title';
import { Section } from '@/components/shared/section';
import { INVOICES_CRUMB } from '@/lib/invoices/types';
import { DraftFacts, DraftHalf } from './invoice-draft-frame';
import { LOADING_PARTIES, LoadingField, LoadingLines, LoadingText } from './invoice-draft-placeholders';
import { InvoicePageSkeleton } from './invoices-skeleton';

/** A draft while it loads: three facts, two lines with their totals, the terms and the texts. */
export function InvoiceDraftSkeleton({ title }: { title: string }) {
  return (
    <FormLayout
      header={{ title, back: INVOICES_CRUMB }}
      state={{
        kind: 'loading',
        badges: true,
        menu: true,
        sections: [
          {
            fields: (
              <DraftFacts>
                {LOADING_PARTIES.map(({ title: party, skeleton }) => (
                  <Section
                    key={party}
                    density="fact"
                    title={party}
                    state={{ kind: 'ready', content: skeleton }}
                  />
                ))}
              </DraftFacts>
            ),
          },
          {
            title: 'Positionen',
            count: null,
            action: { label: 'Position hinzufügen', icon: Plus, variant: 'outline', loading: true },
            fields: <LoadingLines />,
          },
          {
            title: 'Leistung und Zahlung',
            fields: (
              <>
                <FormPair>
                  <LoadingField label="Leistungsdatum" help="Bei einem Zeitraum der erste Tag." />
                  <LoadingField label="Leistung bis" help="Nur bei einem Leistungszeitraum." />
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
                  <LoadingField
                    label="Referenz des Kunden"
                    help="Zum Beispiel Kostenstelle oder Leitweg-ID."
                  />
                </FormPair>
              </>
            ),
          },
          {
            title: 'Texte',
            fields: (
              <>
                <LoadingText label="Einleitung" />
                <LoadingText label="Schlusstext" />
              </>
            ),
          },
        ],
        secondary: [
          { label: 'Vorschau', icon: FileText },
          { label: 'Ausstellen', icon: Stamp },
        ],
        submit: { label: 'Speichern' },
      }}
    />
  );
}

/**
 * The invoice page while it loads: a draft's form where a control of the app opened a draft, otherwise an
 * issued invoice. An address opened directly does not say which it is.
 */
export function InvoiceLoading() {
  const preview = useRecordPreview();
  return preview?.shape === 'form' ? <InvoiceDraftSkeleton title={preview.title} /> : <InvoicePageSkeleton />;
}
