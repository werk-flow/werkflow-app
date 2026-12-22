'use client';

import {
  ArrowUpRight,
  Briefcase,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Inbox,
  ListChecks,
  ListTodo,
  Pencil,
  ReceiptText,
} from 'lucide-react';
import Link from 'next/link';
// eslint-disable-next-line no-restricted-syntax -- a status glyph, not a search field
import { Search } from 'lucide-react';

import { ChatPrompt } from '@/components/shared/chat-message';
import { AiInlineText } from '@/components/shared/ai-markdown';
import { Button } from '@/components/ui/button';
import { Marker } from '@/components/ui/marker';
import { PlainButton } from '@/components/ui/plain-button';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { TextLink } from '@/components/ui/text-link';
import { useClientRead } from '@/hooks/use-client-read';
import type { AiPageLink, AiQuestionRow, AiTodoRow, AiToolOutcome, AiToolRow } from '@/lib/ai/thread-types';
import { singleToolLine, toolLabel } from '@/lib/ai/tools/tool-lines';
import { readInBackground } from '@/lib/data/background-read-client';
import { lieferscheinCard } from '@/lib/ui/ki-lieferschein';
import { toolDetailLines } from '@/lib/ui/ki-rows';
import { KiLieferscheinCard } from './ki-lieferschein-card';
import { NESTED_ENTRIES } from './use-virtual-timeline';
import { cn } from '@/lib/utils';

// The rows of the agent's work in a WerkFlow KI thread (werk-flow/werkflow-planning#533):
// tool calls, questions and to-do lists. Every text in them is model or record
// text and renders through the one safe renderer (B11).

const CONTROL_ICONS = { read: Search, draft: Pencil, confirm: Check } as const;

const OUTCOME_TEXT: Readonly<Record<Exclude<AiToolOutcome, 'ok'>, string>> = {
  refused: 'Nicht erlaubt',
  failed: 'Fehlgeschlagen',
  not_run: 'Nicht ausgeführt',
};

/** An opened tool row's input and result, read when it opens and never with the thread (brief non-negotiable 5). */
function KiToolDetail({
  organizationId,
  threadId,
  row,
}: {
  organizationId: string;
  threadId: string;
  row: AiToolRow;
}): React.JSX.Element {
  'use memo';
  const read = useClientRead({
    read: (signal) => readInBackground('ki-tool-detail', { organizationId, threadId, key: row.key }, signal),
    deps: [organizationId, threadId, row.key, row.revision],
    failureMessage: 'Die Details konnten nicht geladen werden.',
  });
  if (read.failure) return <SectionError failure={read.failure} />;
  if (!read.data)
    return (
      <div className="space-y-2 py-1 pl-6" aria-hidden="true">
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  const { detail } = read.data;
  const card = lieferscheinCard(detail.result);
  if (card)
    return (
      <div className="ml-2 border-l py-1 pl-4">
        <KiLieferscheinCard card={card} />
      </div>
    );
  const lines = toolDetailLines(detail);
  return (
    <div className="ml-2 space-y-2 border-l py-1 pl-4 text-muted-foreground">
      {lines.input.map((line) => (
        <p key={line}>
          <AiInlineText text={line} />
        </p>
      ))}
      {lines.entries.length > 0 && (
        <ul className="space-y-1">
          {lines.entries.map((entry, index) => (
            <li key={index}>
              <span className="flex flex-wrap gap-x-2">
                <AiInlineText text={entry.text} />
                {entry.href && (
                  <TextLink href={entry.href} prefetch={false}>
                    Öffnen
                  </TextLink>
                )}
              </span>
              {entry.details.map((detail, line) => (
                <span key={line} className="block pl-4 text-xs">
                  <AiInlineText text={detail} />
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
      {row.outcome === 'ok' && lines.entries.length === 0 && !detail.resultOmitted && <p>Nichts gefunden.</p>}
      {lines.total !== null && lines.total > lines.entries.length && <p>{lines.total} Treffer insgesamt</p>}
      {detail.resultOmitted && <p>Das Ergebnis ist zu groß, um es hier zu zeigen.</p>}
    </div>
  );
}

function ToolLabel({ row, onCard, state }: { row: AiToolRow; onCard: boolean; state: string | null }) {
  'use memo';
  if (!onCard)
    return (
      <span
        className={cn(
          'min-w-0 flex-1 text-xs text-muted-foreground',
          row.control === 'read' ? 'truncate' : 'basis-40',
        )}
      >
        <AiInlineText text={singleToolLine(row)} links={false} />
      </span>
    );
  const result = state ?? row.summary;
  return (
    <span className="min-w-0 flex-1 font-semibold">
      <AiInlineText text={toolLabel(row)} links={false} />
      {result && (
        <span className="block text-xs font-normal text-muted-foreground">
          <AiInlineText text={result} links={false} />
        </span>
      )}
    </span>
  );
}

function toolState(running: boolean | 'stopped', outcome: AiToolRow['outcome']): string | null {
  if (running === true) return 'läuft …';
  if (running === 'stopped') return 'Abgebrochen';
  return outcome && outcome !== 'ok' ? OUTCOME_TEXT[outcome] : null;
}

/** A tool call: collapsed to its label and state; opening it reads what the tool got and gave. */
export function KiToolRow({
  row,
  running,
  organizationId,
  threadId,
  open,
  onToggle,
  onCard = false,
}: {
  row: AiToolRow;
  running: boolean | 'stopped';
  organizationId: string;
  threadId: string;
  /** Kept by the timeline, so a row scrolled out of view and back stays open. */
  open: boolean;
  onToggle: () => void;
  /** A row of the card of checks, whose title stands out above its summary (KiChecks). */
  onCard?: boolean;
}) {
  'use memo';
  const Icon = CONTROL_ICONS[row.control];
  const readComplete = row.control === 'read' && row.status === 'complete' && row.outcome === 'ok';
  const state = toolState(running, row.outcome);
  const problem = row.outcome === 'refused' || row.outcome === 'failed';
  const header = (
    <>
      {readComplete ? (
        <Marker name="fulfilled">{null}</Marker>
      ) : onCard ? (
        <Marker family={problem ? 'problem' : running === true ? 'running' : 'waiting'}>{null}</Marker>
      ) : (
        <Icon className="text-muted-foreground" aria-hidden="true" />
      )}
      <ToolLabel row={row} onCard={onCard} state={state} />
      {/* The state and the opener's chevron wrap as one, so a narrow row never leaves the chevron alone. */}
      {((!onCard && state) || row.hasDetail) && (
        <span className={cn('ml-auto flex items-center gap-2', onCard && 'mt-0.5')}>
          {!onCard &&
            state &&
            (problem ? (
              <Marker family="problem" secondary>
                {state}
              </Marker>
            ) : (
              <span className={cn('text-xs text-muted-foreground', running === true && 'animate-live')}>
                {state}
              </span>
            ))}
          {row.hasDetail && (
            <ChevronRight
              className={cn('text-muted-foreground transition-transform', open && 'rotate-90')}
              aria-hidden="true"
            />
          )}
        </span>
      )}
    </>
  );
  const shape = cn(
    'flex min-h-11 w-full rounded-md text-left sm:min-h-8 [&_svg]:size-4 [&_svg]:shrink-0',
    onCard ? 'items-start gap-2.5 py-2' : 'flex-wrap items-center gap-2',
    !onCard && row.control === 'read' && 'gap-1.5',
  );
  return (
    <li className="text-sm" aria-busy={running === true || undefined}>
      {row.hasDetail ? (
        <PlainButton aria-expanded={open} className={shape} onClick={onToggle} data-row-opener={row.key}>
          {header}
        </PlainButton>
      ) : (
        <div className={shape}>{header}</div>
      )}
      {open && <KiToolDetail organizationId={organizationId} threadId={threadId} row={row} />}
    </li>
  );
}

/**
 * Two or more reads of one turn on one card: what the agent checked before it answered, one row each.
 * It starts open, as the mockup draws it.
 */
export function KiChecks({
  rows,
  open,
  onToggle,
  children,
}: {
  rows: readonly AiToolRow[];
  open: boolean;
  onToggle: () => void;
  /** The rows, each a list item. */
  children: React.ReactNode;
}) {
  'use memo';
  return (
    <li className="rounded-lg border bg-background text-sm">
      <PlainButton
        aria-expanded={open}
        className="flex min-h-11 w-full items-start gap-2 px-3.5 py-2 text-left md:items-center [&_svg]:size-4 [&_svg]:shrink-0"
        onClick={onToggle}
      >
        <ListChecks className="mt-0.5 text-muted-foreground md:mt-0" aria-hidden="true" />
        {/* The names of the checks stand below the count on the phone and beside it on the desktop (`.tl-h`). */}
        <span className="min-w-0 flex-1 md:flex md:items-baseline md:gap-2">
          <span className="block font-semibold md:shrink-0">{rows.length} Prüfungen</span>
          <span className="block truncate text-xs text-muted-foreground">
            {rows.map(toolLabel).join(', ')}
          </span>
        </span>
        <ChevronDown
          className={cn('mt-0.5 text-muted-foreground transition-transform md:mt-0', open && 'rotate-180')}
          aria-hidden="true"
        />
      </PlainButton>
      {open && (
        <ul data-slot={NESTED_ENTRIES} className="border-t px-3.5 py-1">
          {children}
        </ul>
      )}
    </li>
  );
}

/**
 * A source's icon: its area's in the navigation, for each record page a read links. The mockup draws the
 * briefcase for Aufträge; Grundlagen shows all three (tests/ui-contracts/foundation-chat.tsx).
 */
const SOURCE_ICONS = [
  ['/auftraege/', Briefcase],
  ['/anfragen/', Inbox],
  ['/angebote/', ReceiptText],
] as const;

const sourceIcon = (href: string) => SOURCE_ICONS.find(([prefix]) => href.startsWith(prefix))?.[1];

/** The pages a turn's reads read, each opening its record („Quellen“). */
export function KiSources({ sources }: { sources: readonly AiPageLink[] }) {
  'use memo';
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {/* The label is the mockup's `.src-l`: 12 px, muted. */}
      <span className="text-xs text-muted-foreground">{sources.length === 1 ? 'Quelle' : 'Quellen'}</span>
      {sources.map((source) => {
        const Icon = sourceIcon(source.href);
        return (
          // A long record number cuts its chip short rather than push it past the screen.
          <Button key={source.href} asChild variant="outline" size="sm" shape="round" className="max-w-full">
            <Link href={source.href} prefetch={false}>
              {Icon && <Icon aria-hidden="true" />}
              <span className="min-w-0 truncate">
                <AiInlineText text={source.label} links={false} />
              </span>
              <ArrowUpRight aria-hidden="true" />
            </Link>
          </Button>
        );
      })}
    </div>
  );
}

/**
 * A question of the agent with the answers it offers. Tapping one sends it as
 * the person's next message; once the thread has a message after it, the
 * question shows what was answered.
 */
export function KiQuestion({
  row,
  answered,
  open,
  onAnswer,
  footer,
}: {
  row: AiQuestionRow;
  /** The person's message after the question, or null. */
  answered: string | null;
  /** The thread's last question without an answer, while no turn runs. */
  open: boolean;
  onAnswer: (option: string) => void;
  /** What ends the turn after its question (TurnFooter in ki-timeline.tsx). */
  footer?: React.ReactNode;
}) {
  'use memo';
  return (
    <li className="space-y-3">
      <ChatPrompt
        kind="question"
        question={row.question}
        options={row.options}
        answered={answered}
        open={open}
        onAnswer={onAnswer}
      />
      {footer}
    </li>
  );
}

/** The agent's plan for the turn; each later call replaces it, so ticked steps show at once. */
export function KiTodoList({ row }: { row: AiTodoRow }) {
  'use memo';
  return (
    <li className="space-y-1 text-sm">
      <p className="flex items-center gap-2 text-muted-foreground">
        <ListTodo className="size-4" aria-hidden="true" />
        Plan
      </p>
      <ul aria-label="Plan" className="space-y-1 pl-6">
        {row.steps.map((step, index) => (
          <li key={index} className="flex items-start gap-2">
            {step.done ? (
              <Marker name="fulfilled">{null}</Marker>
            ) : (
              <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <span className={cn('min-w-0', step.done && 'text-muted-foreground line-through')}>
              <AiInlineText text={step.text} />
              <span className="sr-only">{step.done ? ', erledigt' : ', offen'}</span>
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}
