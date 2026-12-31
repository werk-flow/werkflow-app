import type { LucideIcon } from 'lucide-react';
import { ChevronRight, WifiOff } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';

import { statusMarkColor } from '@/components/auftraege/status-classes';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { PAGE_TITLE_CLASS } from '@/components/shared/page-title';
import { SectionTitle } from '@/components/shared/section-title';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

// One person's day: the greeting, what runs now, the visits and the personal links. The start page and its
// loading view compose these parts. Repeated pieces are plain functions, so a row costs no component render.

const space = (units: number) => `calc(var(--spacing) * ${units})`;

/** One distance below a container width, another from it on. Container math adds no class to the stylesheet. */
const from = (width: string, narrow: number, wide: number) =>
  `clamp(${space(narrow)}, calc(${space(narrow)} + (100cqw - ${width} + 1px) * 9999), ${space(wide)})`;

// The schedule and then the personal links leave the stack at the widths of the `@4xl` and `@7xl` row spans.
const SPLIT = '56rem';
const WIDE = '80rem';
const sectionGap = from(SPLIT, 6.5, 7.5);
// Now takes 1.15 of the two columns' 2.15 parts. With a third column it takes one part like the schedule.
const nowTrack = `minmax(min((100cqw - ${space(9)}) * 1.15 / 2.15, max(0px, (${WIDE} - 100cqw) * 9999)), 1fr)`;
const DAY_WIDTH = { maxWidth: space(410) };

export const PERSONAL_ICON = 'size-5 shrink-0 sm:size-4.5';

/**
 * On the desktop the greeting stands in the title's place, and the title stays for assistive technology. It keeps
 * its own width there: the header's padding would leave it none, and a screen reader may then spell it out.
 */
export function ListDayFrame({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <PageShell pattern="list-page">
      <div className="shrink-0 md:sr-only" style={{ minWidth: 'max-content' }}>
        {header}
      </div>
      {children}
    </PageShell>
  );
}

const GREETING_CLASS = cn(PAGE_TITLE_CLASS, 'text-greeting leading-tight');
const DATE_CLASS = 'mt-1 text-action leading-normal';

/** Until the browser knows the hour there is no date, and the words only hold the greeting's room. */
export function ListDayBody({
  greeting: { words, date },
  children,
}: {
  greeting: { words: string; date: string | null };
  children: ReactNode;
}) {
  return (
    <PageBody className="md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
      <div className="mx-auto" style={{ ...DAY_WIDTH, marginBottom: space(5.5) }}>
        {date ? (
          <>
            <SectionTitle as="h2" className={cn(GREETING_CLASS, 'text-foreground wrap-anywhere')}>
              {words}
            </SectionTitle>
            <p className={cn(DATE_CLASS, 'text-muted-foreground')}>{date}</p>
          </>
        ) : (
          <>
            {/* The greeting itself, unseen: only a heading has the heading's typeface, so only it wraps alike. */}
            <Skeleton className="w-fit">
              <SectionTitle as="h2" className={cn(GREETING_CLASS, 'invisible wrap-anywhere')}>
                {words}
              </SectionTitle>
            </Skeleton>
            <Skeleton className={cn(DATE_CLASS, 'h-lh w-36')} />
          </>
        )}
      </div>
      <div data-pattern-region="results">{children}</div>
    </PageBody>
  );
}

/** The on-call read starts independently, even while the other three parts load. */
export function ListDay({ children, onCall }: { children: ReactNode; onCall: ReactNode }) {
  return (
    <div className="@container mx-auto" style={DAY_WIDTH}>
      <div
        className="grid items-start"
        style={{
          // Fill four rows downwards. Each full-height part starts a new column after it.
          gridAutoFlow: 'column',
          gridTemplateRows: 'auto auto auto 1fr',
          gridTemplateColumns: nowTrack,
          gridAutoColumns: 'minmax(0, 1fr) minmax(0, 0.85fr)',
          columnGap: from(WIDE, 9, 10),
        }}
      >
        {children}
        <div className="min-w-0">{onCall}</div>
      </div>
    </div>
  );
}

/** Now spans the left column. At full width the schedule gets its own column too. */
export function ListDayParts({
  now,
  visit,
  schedule,
  personal,
  loading = false,
}: {
  now: ReactNode;
  /** Where the running visit goes once it is known. Until then nothing holds its place. */
  visit?: (node: HTMLDivElement | null) => void;
  schedule: ReactNode;
  personal: ReactNode;
  loading?: boolean;
}) {
  return (
    <div className="contents" aria-hidden={loading || undefined}>
      <div
        className="flex min-w-0 flex-col @4xl:row-span-4"
        style={{ gap: sectionGap, paddingBottom: sectionGap }}
      >
        {now}
        {visit && <div className="contents" ref={visit} />}
      </div>
      <div className="min-w-0 @7xl:row-span-4" style={{ paddingBottom: sectionGap }}>
        {schedule}
      </div>
      <div className="min-w-0">{personal}</div>
    </div>
  );
}

/** The phone's bar for the one next action. It keeps clear of the clock and hides while nothing is in it. */
export function ListDayDock({ ref }: { ref: (node: HTMLDivElement | null) => void }) {
  return (
    <div
      ref={ref}
      data-pattern-region="primary"
      className="shrink-0 border-t px-4 py-2.5 pb-3 empty:hidden md:hidden"
    />
  );
}

const SUMMARY_LINK = {
  variant: 'outline',
  size: 'choice',
  className: 'w-full justify-between gap-3 rounded-lg bg-card px-3 py-2 font-normal sm:py-3',
} as const;

/** The day's figures as one link. Its lines may load on their own, so the link keeps its focus. */
export function ListDaySummary({
  href,
  testId,
  children,
}: {
  href: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div className="pt-0.5">
      <Button asChild {...SUMMARY_LINK}>
        <Link href={href} prefetch={false} data-testid={testId}>
          {children}
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      </Button>
    </div>
  );
}

/** Two lines for each on a phone, also while they load. The link then takes its name from where it leads. */
export function listDaySummaryLines(status?: ReactNode, detail?: ReactNode) {
  const row = 'flex min-h-8 items-center sm:min-h-0';
  return (
    <div className="flex min-w-0 flex-col gap-y-1 text-action leading-4 sm:gap-y-2">
      {!status && <span className="sr-only">Zeiterfassung öffnen</span>}
      <div className={row}>{status ?? <Skeleton className="h-4 w-48" />}</div>
      <div className={row}>{detail ?? <Skeleton className="h-4 w-40" />}</div>
    </div>
  );
}

export function listDaySummarySkeleton() {
  return (
    <div className="pt-0.5">
      <div className={cn(buttonVariants(SUMMARY_LINK))}>{listDaySummaryLines()}</div>
    </div>
  );
}

// The field shell sets a 44 px minimum on phone controls. The link stretches across its whole 48 px row.
const PERSONAL_LINK = {
  variant: 'link',
  size: 'list-action',
  className: 'w-full rounded-none border-t px-0 py-2.5 text-sm leading-normal',
} as const;
const PERSONAL_CONTENT = 'flex w-full items-center gap-3';

export function ListDayLink({
  href,
  testId,
  icon: Icon,
  label,
}: {
  href: string;
  testId: string;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <div className="flex min-h-12">
      <Button asChild {...PERSONAL_LINK}>
        <Link href={href} prefetch={false} data-testid={testId}>
          <span className={PERSONAL_CONTENT}>
            <Icon className={PERSONAL_ICON} aria-hidden />
            {label}
            <ChevronRight className={cn(PERSONAL_ICON, 'ml-auto')} aria-hidden />
          </span>
        </Link>
      </Button>
    </div>
  );
}

export function listDayLinkSkeleton() {
  return (
    <div className="flex min-h-12">
      <div className={cn(buttonVariants(PERSONAL_LINK))}>
        <div className={PERSONAL_CONTENT}>
          <Skeleton className={PERSONAL_ICON} />
          <Skeleton className="h-5 w-24" />
          <Skeleton className={cn(PERSONAL_ICON, 'ml-auto')} />
        </div>
      </div>
    </div>
  );
}

/** The visits under what says how current they are. */
export function ListDaySchedule({
  offlineSince,
  failure,
  children,
}: {
  /** The time of the saved day while the device has no signal. */
  offlineSince: string | null;
  failure: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3">
      {offlineSince && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <WifiOff className="size-4 shrink-0" aria-hidden="true" />
          Offline · Stand {offlineSince}
        </p>
      )}
      {failure}
      {children}
    </div>
  );
}

// These props go straight on a registry Button link. ListRow here would split the shell's
// shared chunks and add a script to every field cold start (lab.field.cold-start).
const ROW = 'flex items-center gap-3 py-3';
const TIME_TRACK = { width: space(18) };
// The width of „Geplant“, the state of a job that is still to come.
const STATUS_TRACK = { width: space(19.5) };

/** One job of the day with all its times. Its title is cut with an ellipsis, everything under it wraps. */
export function listDayRow({
  id,
  href,
  title,
  about,
  next,
  times,
  current,
  status,
}: {
  id: string;
  href: string;
  title: string;
  about: ReactNode;
  /** The step after it: a quiet label before the step, or the label alone. */
  next: { label: string; step?: string } | null;
  /** No start is a whole day. */
  times: readonly { start: string | null; end: string | null }[];
  current: boolean;
  status: ReactNode;
}): ReactElement {
  const secondary = current ? 'text-foreground' : 'text-muted-foreground';
  return (
    <li key={id} className={cn(!current && 'border-b last:border-b-0')}>
      <div style={{ marginInline: space(-3) }}>
        <Button
          asChild
          size="choice"
          variant="ghost"
          className={cn(
            ROW,
            'w-full px-3 text-left',
            current && statusMarkColor('currentVisit', 'running'),
            'text-foreground',
          )}
        >
          <Link href={href} prefetch={false} data-row-id={id}>
            <span className="shrink-0 text-action tabular-nums" style={TIME_TRACK}>
              {times.map(({ start, end }, index) => (
                <span key={index} className="block">
                  {start ? (
                    <>
                      {start}
                      <span className="sr-only"> Uhr</span>
                    </>
                  ) : (
                    'Ganztägig'
                  )}
                  {end && <span className={cn('block text-xs font-normal', secondary)}>bis {end}</span>}
                </span>
              ))}
            </span>
            <span className="min-w-0 flex-1 text-xs font-normal wrap-anywhere">
              <span className="block truncate text-sm font-semibold" title={title}>
                {title}
              </span>
              <span className={cn('block', secondary)}>{about}</span>
              {next && (
                <span className="block">
                  <span className={secondary}>{next.label}</span>
                  {next.step && ` ${next.step}`}
                </span>
              )}
            </span>
            {status}
          </Link>
        </Button>
      </div>
    </li>
  );
}

/** Each line of a wrapped text as its own bar. */
const LINE_BARS = {
  maskImage: 'repeating-linear-gradient(black 0 0.75lh, transparent 0.75lh 1lh)',
};

// Unseen words of a usual length, so a loading row wraps where a real one does.
const USUAL_JOB = [
  'Wartung',
  'Hausverwaltung Lindenhof GmbH · Gartenstraße 12, 28195 Bremen',
  'Als Nächstes: Alte Therme reinigen',
];

/** Three jobs as they usually are: with the customer's address and the next step under the title. */
export function listDayRowsSkeleton() {
  return ['first', 'second', 'third'].map((row) => (
    <div key={row} className={cn(ROW, 'border-b last:border-b-0')} aria-hidden="true">
      <div className="shrink-0 space-y-1" style={TIME_TRACK}>
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-3 w-14" />
      </div>
      <div className="min-w-0 flex-1 text-xs wrap-anywhere">
        {USUAL_JOB.map((words, line) => (
          <Skeleton key={words} className={line === 0 ? 'text-sm' : ''} style={LINE_BARS}>
            <span className="invisible">{words}</span>
          </Skeleton>
        ))}
      </div>
      <Skeleton className="h-5" style={STATUS_TRACK} />
    </div>
  ));
}
