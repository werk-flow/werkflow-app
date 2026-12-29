import { Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { Section, type RegionState } from '@/components/shared/section';
import { Badge } from '@/components/ui/badge';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

type Content = { children: ReactNode };

/** Both sets of terms have one edit button at the far end of their heading. */
export function TermsSection({
  title,
  edit,
  state,
}: {
  title: 'Konditionen' | 'Zahlungsbedingungen';
  edit: (() => void) | undefined;
  state: RegionState;
}) {
  if (!edit) return <Section title={title} state={state} />;
  return (
    <Section
      title={title}
      action={{ label: 'Ändern', name: `${title} ändern`, icon: Pencil, onClick: edit }}
      state={state}
    />
  );
}

/** Three values in both editors, with each field on its own line on a phone. */
export function ConditionFields({ children }: Content) {
  return <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-x-6">{children}</div>;
}
export function TermsChoice({ label, hint, children }: Content & { label: string; hint: string }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      {children}
      <span className="font-medium">
        {label}
        <span className="mt-1 block text-xs leading-normal font-normal text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

export function PaymentSummary({ label, children }: Content & { label: ReactNode }) {
  return (
    <div className="text-action">
      <p className="flex items-center gap-1.5 text-sm">{label}</p>
      <p className="mt-1 text-muted-foreground">{children}</p>
    </div>
  );
}

export function ConditionList({ children }: Content) {
  return <div className="grid gap-2 text-action">{children}</div>;
}
export function ConditionRow({ title, children }: Content & { title: ReactNode }) {
  return (
    <li className="grid gap-2 py-3">
      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">{title}</p>
      {children}
    </li>
  );
}

export function ConditionDiscounts({ entries }: { entries: readonly { label: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-3 gap-2">
      {entries.map(({ label, value }) => (
        <div key={label} className="min-w-0">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function PriceLines({ children }: Content) {
  return <ul className="grid gap-1">{children}</ul>;
}
export function PriceLine({ label, archived, children }: Content & { label: string; archived: boolean }) {
  return (
    <li className="flex flex-wrap justify-between gap-x-3">
      <span className="min-w-0 break-words">
        {label}
        {archived && (
          <Badge variant="outline" className="ml-2">
            Archiviert
          </Badge>
        )}
      </span>
      <span className="tabular-nums">{children}</span>
    </li>
  );
}

// The explanatory sentences wrap onto another line on a phone.
export const DESCRIPTION = (
  <div className="grid w-full max-w-md gap-1">
    <Skeleton className="h-5 w-full" />
    <Skeleton className="h-4 w-1/2 sm:hidden" />
  </div>
);

export const CONDITIONS = (
  <div className="flex flex-col items-start gap-1.5 py-4">
    <Skeleton className="h-5 w-56" />
    {DESCRIPTION}
    <ButtonSkeleton variant="outline" className="mt-1.5">
      Konditionen festlegen
    </ButtonSkeleton>
  </div>
);

export const PAYMENT_TERMS = (
  <div className="grid gap-1">
    <Skeleton className="h-5 w-2/3" />
    <Skeleton className="h-5 w-full" />
    <Skeleton className="h-4 w-full sm:hidden" />
    <Skeleton className="h-4 w-3/4" />
  </div>
);
