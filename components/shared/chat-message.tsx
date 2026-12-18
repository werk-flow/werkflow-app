import { MessageCircleQuestion, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { AiInlineText, AiMarkdown } from '@/components/shared/ai-markdown';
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

/** First contact, with the role's guidance visible before the person sends anything. */
export function ChatStart(
  props:
    | { kind: 'loading' }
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
      {props.kind === 'ready' && props.children}
      <ul className="grid gap-2 @lg:gap-2.5">
        {notes.map((note) => (
          <ListRow key={note} variant="panel" skeleton={props.kind === 'loading'} asChild>
            <li className="text-sm wrap-anywhere">
              {props.kind === 'loading' ? <Skeleton className={cn('h-15 @lg:h-10', note)} /> : note}
            </li>
          </ListRow>
        ))}
      </ul>
    </div>
  );
}
