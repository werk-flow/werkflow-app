import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { DraftLineFrame } from './invoice-draft-frame';

export function LoadingField({ label, help }: { label: string; help?: string }) {
  return (
    <Field density="form" label={label} description={help}>
      <Skeleton className="h-11 md:h-9" />
    </Field>
  );
}

export function LoadingText({ label }: { label: string }) {
  return (
    <Field density="form" label={label}>
      <Skeleton className="min-h-22 md:min-h-18.5" />
    </Field>
  );
}

/** The customer is the larger one, and the recipient has an address. */
export const LOADING_PARTIES = [
  { title: 'Kunde', skeleton: <Skeleton className="h-6 w-3/4" /> },
  {
    title: 'Rechnungsempfänger',
    skeleton: (
      <>
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-5 w-3/4" />
      </>
    ),
  },
  { title: 'Abrechnen für', skeleton: <Skeleton className="h-5 w-3/4" /> },
];
const AMOUNTS = ['Menge', 'Einheit', 'Einzelpreis netto', 'USt.'];

/** Two lines, the catalog and the totals of a draft. */
export function LoadingLines() {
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
            net={<Skeleton className="h-5" />}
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
