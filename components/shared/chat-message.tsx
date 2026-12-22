import {
  Check,
  Copy,
  type LucideIcon,
  MessageCircleQuestion,
  RotateCcw,
  Sparkles,
  Square,
} from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { AiInlineText, AiMarkdown } from '@/components/shared/ai-markdown';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { PlainButton } from '@/components/ui/plain-button';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { cn } from '@/lib/utils';

/**
 * Where an answer stands. A written one names its current step and offers to stop it; a failed one says what
 * that means for the question, and sends it again where a second try may get further.
 */
export type ChatAnswerState =
  | { kind: 'done' }
  | {
      kind: 'writing';
      step: string | null;
      stop: { stopping: boolean; onStop: () => void } | null;
    }
  | { kind: 'stopped'; note: string }
  | { kind: 'failed'; explanation: string; onResend: (() => void) | null };

/** `time`: when the server took the message, as the clock reads it („09:40“); absent until then. */
type MessageProps =
  | { kind: 'user'; text: string; time?: string | undefined; unconfirmed?: boolean | undefined }
  | {
      kind: 'assistant';
      speaker: string;
      text: string;
      time?: string | undefined;
      state: ChatAnswerState;
      /** The turn's work under the speaker and above the text, as the mockup's `.m-a` draws it: a list. */
      work?: ReactNode;
      /** What follows the answer inside its item, such as its sources and „Kopieren“. */
      footer?: ReactNode;
    }
  | { kind: 'loading' };

/** What a written answer does now, three dots and its step, then placeholder lines until its first text. */
function AnswerProgress({ step, text }: { step: string | null; text: string }) {
  return (
    <>
      <p role="status" className="flex items-baseline gap-2 text-xs">
        <span aria-hidden="true" className="answer-dots shrink-0">
          <span />
          <span />
          <span />
        </span>
        <span className="min-w-0">{step ? `${step} …` : 'Schreibt …'}</span>
      </p>
      {text ? (
        <AiMarkdown text={text} />
      ) : (
        <div data-slot="answer-placeholder" className="space-y-2.5">
          <Skeleton className="h-3 w-[92%]" />
          <Skeleton className="h-3 w-[84%]" />
          <Skeleton className="h-3 w-[58%]" />
        </div>
      )}
    </>
  );
}

function AnswerBody({ text, state }: { text: string; state: ChatAnswerState }) {
  if (state.kind === 'writing')
    return (
      <>
        <AnswerProgress step={state.step} text={text} />
        {state.stop && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            pending={state.stop.stopping}
            onClick={state.stop.onStop}
          >
            <Square aria-hidden="true" />
            Stopp
          </Button>
        )}
      </>
    );
  return (
    <>
      {text && <AiMarkdown text={text} />}
      {state.kind === 'stopped' && <p className="text-muted-foreground">{state.note}</p>}
      {state.kind === 'failed' && (
        <SectionError
          title="Die Antwort konnte nicht fertig werden"
          held
          {...(state.onResend ? { onRetry: state.onResend, retryLabel: 'Erneut senden' } : {})}
        >
          {state.explanation}
        </SectionError>
      )}
    </>
  );
}

/** A message is one list item (`chat-message`), including while its answer streams. */
export function ChatMessage(props: MessageProps) {
  if (props.kind === 'loading')
    return (
      <li aria-hidden="true" className="space-y-3">
        <Skeleton className="ml-auto h-10 w-2/3 rounded-lg" />
        <Skeleton className="h-5 w-28" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </li>
    );
  if (props.kind === 'user')
    return (
      <li
        data-slot="chat-message"
        className="flex flex-col items-end gap-1"
        {...unconfirmedMarker(props.unconfirmed)}
      >
        <p className="max-w-4/5 rounded-lg rounded-br-xs bg-panel px-3.5 py-2.5 text-sm wrap-anywhere whitespace-pre-wrap">
          {props.text}
        </p>
        {props.time && <span className="text-xs text-muted-foreground">{props.time}</span>}
      </li>
    );
  return (
    <li
      data-slot="chat-message"
      className="min-w-0 space-y-3 text-sm leading-relaxed wrap-anywhere"
      aria-busy={props.state.kind === 'writing' || undefined}
    >
      <div className="flex items-center gap-2 text-action font-semibold">
        <Sparkles aria-hidden="true" className="size-4" />
        {props.speaker}
        {props.time && <span className="text-xs font-normal text-muted-foreground">{props.time}</span>}
      </div>
      {props.work}
      <AnswerBody text={props.text} state={props.state} />
      {props.footer}
    </li>
  );
}

/** How long „Kopiert“ shows before the button offers to copy again. */
const COPIED_MS = 2000;

/**
 * Under the final whole answer: „Kopieren“ puts its text on the clipboard, and „Neu antworten“ asks its
 * question again where that cannot make anything twice (`onAnswerAgain` null otherwise).
 */
export function ChatAnswerActions({
  text,
  onAnswerAgain,
}: {
  text: string;
  onAnswerAgain: (() => void) | null;
}) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  // „Kopiert“ in the press's frame; a refused clipboard takes it back and says so.
  const onCopy = (): void => {
    setCopy('copied');
    navigator.clipboard.writeText(text).catch(() => setCopy('failed'));
    setTimeout(() => setCopy((current) => (current === 'copied' ? 'idle' : current)), COPIED_MS);
  };
  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        size="icon"
        variant="ghost"
        label={copy === 'copied' ? 'Kopiert' : 'Kopieren'}
        className="text-muted-foreground"
        onClick={onCopy}
      >
        {copy === 'copied' ? <Check /> : <Copy />}
      </Button>
      {onAnswerAgain && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          label="Neu antworten"
          className="text-muted-foreground"
          onClick={onAnswerAgain}
        >
          <RotateCcw />
        </Button>
      )}
      <span
        aria-live="polite"
        className={cn('text-xs text-muted-foreground', copy !== 'failed' && 'sr-only')}
      >
        {copy === 'copied' ? 'Kopiert' : copy === 'failed' ? 'Kopieren hat nicht geklappt.' : ''}
      </span>
    </div>
  );
}

type PromptProps =
  | { kind: 'loading' }
  | { kind: 'task'; label: string; onAsk: () => void }
  | {
      kind: 'question';
      question: string;
      options: readonly string[];
      answered: string | null;
      open: boolean;
      onAnswer: (option: string) => void;
    };

/** Only an offered task or an open question sends a message. */
export function ChatPrompt(props: PromptProps) {
  if (props.kind === 'loading') return <Skeleton className="h-16 w-full rounded-lg" />;
  if (props.kind === 'task')
    return (
      <ListRow variant="panel" interactive asChild className="w-full text-left">
        <PlainButton focusAppearance="surface" onClick={props.onAsk}>
          <Sparkles aria-hidden="true" className="size-4 shrink-0 text-primary-text" />
          <span className="text-sm font-semibold">{props.label}</span>
        </PlainButton>
      </ListRow>
    );
  return (
    <div className="space-y-3 rounded-lg bg-panel p-4 text-sm wrap-anywhere">
      <div className="flex gap-2">
        <MessageCircleQuestion className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <AiMarkdown text={props.question} />
      </div>
      <div role="group" aria-label="Antworten" className="flex flex-wrap gap-2">
        {props.options.map((option) => (
          <Button
            key={option}
            type="button"
            variant={props.answered === option ? 'selected' : 'outline'}
            size="choice"
            aria-pressed={props.answered === option}
            disabled={!props.open}
            onClick={() => props.onAnswer(option)}
          >
            <AiInlineText text={option} links={false} />
          </Button>
        ))}
      </div>
      {props.answered !== null && !props.options.includes(props.answered) && (
        <p className="text-sm text-muted-foreground">
          Deine Antwort: <AiInlineText text={props.answered} />
        </p>
      )}
    </div>
  );
}

/** A question from the person's own work that `ChatStarters` offers: a tap asks it. */
export type ChatStarterItem = {
  key: string;
  icon: LucideIcon;
  question: string;
  /** The figure the question is about, such as „6 Aufträge“. */
  meta: string;
  onAsk: () => void;
};

/**
 * Questions from the person's own work under the introduction („Aus deinem Betrieb“), in panel-filled
 * cards: two columns from the tablet on, one on the phone, which shows the first three. While the
 * page loads, a placeholder holds each card's place: `questionLines` gives the lines of each question.
 * A failed read keeps the cards that loaded and offers to read the page again.
 */
export function ChatStarters(
  props:
    | { kind: 'ready'; items: readonly ChatStarterItem[]; failed?: boolean }
    | { kind: 'loading'; questionLines: readonly number[] },
) {
  const id = useId();
  const cards =
    props.kind === 'ready'
      ? props.items.map(({ key, icon: Icon, question, meta, onAsk }) => (
          <ListRow
            key={key}
            variant="panel"
            interactive
            asChild
            className="w-full items-start gap-3 text-left"
          >
            <PlainButton data-slot="chat-starter" focusAppearance="surface" onClick={onAsk}>
              <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary-text" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{question}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{meta}</span>
              </span>
            </PlainButton>
          </ListRow>
        ))
      : props.questionLines.map((lines, index) => (
          <ListRow
            key={index}
            skeleton
            rowId="chat-starter"
            variant="panel"
            className="w-full items-start gap-3"
          >
            <Skeleton className="mt-0.5 size-4 shrink-0" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Skeleton className={cn('w-4/5 text-sm', lines > 1 ? 'h-10' : 'h-lh')} />
              <Skeleton className="h-lh w-1/3 text-xs" />
            </span>
          </ListRow>
        ));
  return (
    <section aria-labelledby={id} className="mt-3 flex flex-col gap-2.5">
      <p id={id} className="text-xs font-medium text-muted-foreground">
        Aus deinem Betrieb
      </p>
      {cards.length > 0 && (
        <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-2.5">
          {cards.map((card, index) => (
            <li key={card.key} className={cn('flex', index >= 3 && 'max-md:hidden')}>
              {card}
            </li>
          ))}
        </ul>
      )}
      {props.kind === 'ready' && props.failed && (
        <RegionLoadError title="Nicht alle Fragen aus deinem Betrieb konnten geladen werden">
          Du kannst trotzdem unten fragen.
        </RegionLoadError>
      )}
    </section>
  );
}

/**
 * A new chat: the greeting and what to ask, then what the page offers to ask. A `title` of null holds the
 * greeting's place, as a loading page does before it knows the hour; the lead needs nothing and stands.
 */
export function ChatStart({
  title,
  lead,
  children,
}: {
  title: string | null;
  lead: string;
  children?: ReactNode;
}) {
  return (
    <div className="@container flex flex-col gap-3 md:gap-5">
      <div className="flex flex-col gap-2 md:gap-2.5">
        {title === null ? (
          <Skeleton className="h-lh w-2/3 text-greeting" />
        ) : (
          <SectionTitle as="h2" className="text-greeting text-foreground">
            {title}
          </SectionTitle>
        )}
        {/* The mockup's measure for the lead: two lines beside a wide column (`.ki-hello p`). */}
        <p className="max-w-[52ch] text-sm text-muted-foreground">{lead}</p>
      </div>
      {children}
    </div>
  );
}
