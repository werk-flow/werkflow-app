import { Section } from '@/components/shared/section';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { BillingStepRow, BillingRowFields, BillingStepFrame } from './billing-row';

/** A fact beside the step usually takes two lines: a company's name, or a number and a title. */
export function FactSkeleton({ line }: { line: 'name' | 'work' }) {
  const height = line === 'name' ? 'my-1 h-4' : 'my-0.5 h-4';
  return (
    <div className="grid">
      <Skeleton className={cn(height, 'w-full')} />
      <Skeleton className={cn(height, 'w-1/2')} />
    </div>
  );
}

/** One source with its decision; the other fields show only once the office chose. */
function LoadingRow() {
  return (
    <BillingStepRow
      loading
      name={<Skeleton className="my-0.5 h-4 w-56 max-w-full" />}
      status={<Skeleton className="h-5 w-24" />}
      figures={<Skeleton className="my-0.5 h-4 w-96 max-w-full" />}
    >
      <BillingRowFields>
        <div className="grid gap-1.5">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-11 md:h-9" />
        </div>
      </BillingRowFields>
    </BillingStepRow>
  );
}

const loadingRows = (count: number) => (
  <div className="divide-y">
    {Array.from({ length: count }, (_, index) => (
      <LoadingRow key={index} />
    ))}
  </div>
);

/** `StepForm` while its sources load: the two sections every step has, and its sum and button. */
export function BillingStepSkeleton() {
  return (
    <div role="status" aria-label="Abrechnung wird geladen">
      <BillingStepFrame
        sum={<Skeleton className="my-0.5 h-4 w-72 max-w-full" />}
        submit={<ButtonSkeleton size="form-submit">Schritt speichern</ButtonSkeleton>}
      >
        <Section
          title="Verbrauchtes Material"
          count={null}
          state={{ kind: 'ready', content: loadingRows(2) }}
        />
        <Section
          title="Arbeitszeit und Fahrtzeit"
          count={null}
          state={{ kind: 'ready', content: loadingRows(1) }}
        />
      </BillingStepFrame>
    </div>
  );
}
