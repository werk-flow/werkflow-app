import { CircleAlert } from 'lucide-react';
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';

import { StaleRegion } from '@/components/shared/stale-region';
import { ListRow } from '@/components/ui/list-row';
import { Marker } from '@/components/ui/marker';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { TextLink } from '@/components/ui/text-link';
import type { BillingReview } from '@/lib/orders/billing-types';
import { cn } from '@/lib/utils';

// The parts „Abrechnung prüfen“ draws itself. They hold its layout; the files that compose them set none
// (docs/technical/drift-guard.md, rule 1).

type OmittedTime = NonNullable<BillingReview['omittedTime']>;

function omissionMessage({ withoutEnd, pending }: OmittedTime): string {
  const count = withoutEnd + pending;
  if (withoutEnd && pending)
    return `${count} Zeitbuchungen sind hier nicht dabei: ${withoutEnd} ohne Ende, ${pending} noch ohne Freigabe.`;
  if (count === 1)
    return withoutEnd
      ? 'Eine Zeitbuchung ist hier nicht dabei: Sie hat noch kein Ende.'
      : 'Eine Zeitbuchung ist hier nicht dabei: Sie wartet noch auf Freigabe.';
  return withoutEnd
    ? `${count} Zeitbuchungen sind hier nicht dabei: Sie haben noch kein Ende.`
    : `${count} Zeitbuchungen sind hier nicht dabei: Sie warten noch auf Freigabe.`;
}

export function OmittedTimeNotice({ time, empty }: { time: OmittedTime; empty: boolean }) {
  return (
    <p className={cn('text-warning-text', empty && 'mb-2.5')}>
      <Marker family={null} glyph={CircleAlert} wrap>
        <span>
          {omissionMessage(time)}{' '}
          <TextLink href={time.href} prefetch={false}>
            {time.targetType === 'job' ? 'Zeiten im Auftrag ansehen' : 'Projekt ansehen'}
          </TextLink>
        </span>
      </Marker>
    </p>
  );
}

/** The page's read: stale after a refresh that failed, or while it lacks a step this page saved. */
export type ReviewRead = Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry' | 'notice'>;

/** What an outdated read makes inert, beside the reason and the retry. */
export function BillingReadRegion({ read, children }: { read: ReviewRead; children: ReactNode }) {
  return <StaleRegion {...read}>{children}</StaleRegion>;
}

/** Whom the step bills, or for which work: the link that is the whole fact. */
export function BillingFactLink({
  href,
  name = false,
  children,
}: {
  href: string;
  /** A customer's name: larger, and hyphenated, since „Wohnungseigentümergemeinschaft“ is wider than the facts. */
  name?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      // Rarely the next step from here: opening the review does not load the customer's page.
      prefetch={name ? false : null}
      style={name ? { hyphens: 'auto' } : undefined}
      className={cn(
        name ? 'text-base font-semibold' : 'text-action font-medium',
        'text-primary-text underline-offset-4 hover:underline',
        PRESS_FEEDBACK_CLASS,
      )}
    >
      {children}
    </Link>
  );
}

/**
 * As many fields side by side as the row has room for, four at most: one on a
 * phone, two beside the facts. The row's own width decides, not the screen's.
 */
const FIELD_COLUMNS = 'repeat(auto-fill, minmax(min(100%, max(240px, calc((100% - 73px) / 4))), 1fr))';

/** The fields of a row's decision. */
export function BillingRowFields({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-4 sm:gap-x-6" style={{ gridTemplateColumns: FIELD_COLUMNS }}>
      {children}
    </div>
  );
}

/**
 * One flat row of the billing step: what it bills, its state at the right end,
 * its figures, and below them the notes and fields of its decision. Compose
 * in a divide-y list.
 */
export function BillingStepRow({
  label,
  name,
  status,
  figures,
  loading = false,
  children,
}: {
  label?: string;
  name: ReactNode;
  status: ReactNode;
  figures: ReactNode;
  loading?: boolean;
  children?: ReactNode;
}) {
  return (
    <ListRow
      variant="result"
      role="group"
      aria-label={label}
      skeleton={loading}
      className="space-y-3 text-sm"
    >
      <div className="space-y-1">
        {/* A long state moves below the name where a phone leaves the name too little room. */}
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="min-w-48 flex-1 font-semibold wrap-anywhere">{name}</div>
          <div className="shrink-0">{status}</div>
        </div>
        <div className="text-action text-muted-foreground">{figures}</div>
      </div>
      {children}
    </ListRow>
  );
}

/** One saved step: its row, its buttons beside the title, and below them its positions. */
export function BillingStepEntry({
  id,
  children,
}: {
  /** Where a link to the step leads, and takes the focus. */
  id: string;
  children: ReactNode;
}) {
  return (
    <div id={id} tabIndex={-1} className="py-1.5">
      {children}
    </div>
  );
}

/** A saved step's buttons. Side by side they leave a tablet's row no room for the step's title. */
export function BillingStepActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-start gap-2 xl:flex-row">{children}</div>;
}

/** Beside the date track of the step's own row, and at the left edge where a phone has no room for it. */
const DETAIL_INDENT = 'clamp(0px, (100% - 480px) * 999, 126px)';

/** The invoices a saved step stands on, under its title. */
export function BillingStepInvoices({ children }: { children: ReactNode }) {
  return (
    <ul className="text-sm" style={{ paddingLeft: DETAIL_INDENT }}>
      {children}
    </ul>
  );
}

/** One invoice of a step: the link to it and its status. */
export function BillingStepInvoice({
  href,
  name,
  status,
}: {
  href: string;
  name: string;
  status: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <Link
        href={href}
        prefetch={false}
        className="font-medium text-primary-text tabular-nums hover:underline"
      >
        {name}
      </Link>
      {status}
    </li>
  );
}

/** A saved step's positions, under its title. */
export function BillingPositions({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y text-sm" style={{ paddingLeft: DETAIL_INDENT }}>
      {children}
    </ul>
  );
}

/** One position: what it holds and its amount, each with a muted line below. */
export function BillingPosition({
  name,
  note,
  amount,
  amountNote,
}: {
  name: string;
  note: string | null;
  amount: string;
  amountNote: string | null;
}) {
  return (
    <li className="flex justify-between gap-x-3 py-2">
      <span className="min-w-0 wrap-anywhere">
        {name}
        {note !== null && <span className="block text-action text-muted-foreground">{note}</span>}
      </span>
      <span className="shrink-0 text-right tabular-nums">
        {amount}
        {amountNote !== null && <span className="block text-action text-muted-foreground">{amountNote}</span>}
      </span>
    </li>
  );
}

/** What a correction can hand back: one position's facts and field below the other, spaced like form fields. */
export function BillingHeldPositions({ children }: { children: ReactNode }) {
  return <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">{children}</div>;
}

/** Figures in one muted line. It breaks between two of them, never inside an amount and its unit. */
export function BillingFigures({ figures }: { figures: readonly string[] }) {
  return figures.map((figure, index) => (
    <span key={index}>
      <span className="inline-block">{index < figures.length - 1 ? `${figure} ·` : figure}</span>{' '}
    </span>
  ));
}

/**
 * The frame of a billing step: its sections, the answer of the last save, and
 * below a line the step's sum beside its button. The loading page draws the
 * same frame.
 */
export function BillingStepFrame({
  children,
  feedback,
  sum,
  submit,
}: {
  children: ReactNode;
  feedback?: ReactNode;
  sum: ReactNode;
  submit: ReactNode;
}) {
  return (
    <>
      <div data-pattern-region="fields" className="grid" style={{ rowGap: 'calc(var(--spacing) * 7)' }}>
        {children}
      </div>
      {feedback && (
        <div data-pattern-region="feedback" className="mt-4">
          {feedback}
        </div>
      )}
      <div
        data-pattern-region="actions"
        className="mt-7 flex flex-col gap-3 border-t pt-4 md:flex-row md:items-center md:justify-between"
      >
        <div className="text-sm">{sum}</div>
        {submit}
      </div>
    </>
  );
}
