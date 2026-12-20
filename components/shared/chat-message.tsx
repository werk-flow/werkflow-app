import { type LucideIcon, MessageCircleQuestion, Sparkles } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { AiInlineText, AiMarkdown } from '@/components/shared/ai-markdown';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Marker } from '@/components/ui/marker';
import { ListRow } from '@/components/ui/list-row';
import { PlainButton } from '@/components/ui/plain-button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';

type MessageProps =
  | { kind: 'user'; text: string; unconfirmed?: boolean | undefined }
  | {
      kind: 'assistant';
      speaker: string;
      text: string;
      writing: boolean;
      failure: string | null;
      recovery?: ReactNode;
    }
  | { kind: 'loading' };

/** A timeline entry is one list item, including while its answer streams. */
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
      <li className="flex justify-end" {...unconfirmedMarker(props.unconfirmed)}>
        <p className="max-w-4/5 rounded-lg rounded-br-xs bg-panel px-3.5 py-2.5 text-sm wrap-anywhere whitespace-pre-wrap">
          {props.text}
        </p>
      </li>
    );
  return (
    <li
      className="min-w-0 space-y-3 text-sm leading-relaxed wrap-anywhere"
      aria-busy={props.writing || undefined}
    >
      <div className="flex items-center gap-2 text-action font-semibold">
        <Sparkles aria-hidden="true" className="size-4" />
        {props.speaker}
      </div>
      {props.text && <AiMarkdown text={props.text} />}
      {props.writing && (
        <p className="animate-live text-sm text-muted-foreground" role="status">
          schreibt …
        </p>
      )}
      {props.failure && props.recovery && <Marker family="problem">Antwort abgebrochen</Marker>}
      <ErrorText>{props.failure}</ErrorText>
      {props.failure && props.recovery}
    </li>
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
  props: (
    | { kind: 'ready'; items: readonly ChatStarterItem[]; failed?: boolean }
    | { kind: 'loading'; questionLines: readonly number[] }
  ) & {
    /** Leaves the phone out, where the cards would push what follows below the composer. */
    desktopOnly?: boolean;
  },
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
    <section
      aria-labelledby={props.kind === 'ready' ? id : undefined}
      className={cn('mt-3 flex flex-col gap-2.5', props.desktopOnly && 'max-md:hidden')}
    >
      {props.kind === 'ready' ? (
        <p id={id} className="text-xs font-medium text-muted-foreground">
          Aus deinem Betrieb
        </p>
      ) : (
        <Skeleton className="h-lh w-28 text-xs" />
      )}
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

/** First contact, with the role's guidance visible before the person sends anything. */
export function ChatStart(
  props:
    | { kind: 'loading'; children?: ReactNode }
    | { kind: 'ready'; title: string; notes: readonly string[]; children?: ReactNode },
) {
  const [intro, ...notes] = props.kind === 'loading' ? ['w-full', 'w-3/4', 'w-4/5', 'w-2/3'] : props.notes;
  return (
    <div
      className="@container flex flex-col gap-3 md:gap-5"
      aria-hidden={props.kind === 'loading' || undefined}
    >
      <div className="flex flex-col gap-2 md:gap-2.5">
        {props.kind === 'loading' ? (
          <>
            <Skeleton className="h-lh w-2/3 text-greeting" />
            <Skeleton className="h-15 w-full @lg:h-10" />
          </>
        ) : (
          <>
            <SectionTitle as="h2" className="text-greeting text-foreground">
              {props.title}
            </SectionTitle>
            <p className="text-sm text-muted-foreground">{intro}</p>
          </>
        )}
      </div>
      {props.children}
      <ul
        className={cn(
          'grid gap-2 pl-5 text-sm wrap-anywhere @lg:gap-2.5',
          props.kind === 'ready' && 'list-disc',
        )}
      >
        {notes.map((note) => (
          <li key={note}>
            {props.kind === 'loading' ? <Skeleton className={cn('h-15 @lg:h-10', note)} /> : note}
          </li>
        ))}
      </ul>
    </div>
  );
}
