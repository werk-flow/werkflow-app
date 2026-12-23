import { ArrowUp, Square } from 'lucide-react';
import { useRef, type FormEventHandler, type KeyboardEventHandler, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export type ChatStop = { stopping: boolean; onStop: () => void };

type ComposerProps =
  | { kind: 'loading' }
  | {
      id: string;
      label: string;
      placeholder: string;
      value: string;
      onChange: (value: string) => void;
      onKeyDown: KeyboardEventHandler<HTMLTextAreaElement>;
      onSubmit: FormEventHandler<HTMLFormElement>;
      attachments?: ReactNode;
      tools: ReactNode;
      error?: string | undefined;
      notes: ReactNode;
      kind: 'send';
      /** While the answer runs the button stops it and the field keeps the next draft. */
      answerPending: ChatStop | null;
    };

/** One field across widths. The tools share its row on phones and sit below the text on desktop. */
export function ChatComposer(props: ComposerProps) {
  // Space and the pointer can be held independently across a change of action.
  const pressed = useRef({ pointer: '', space: '' });
  if (props.kind === 'loading')
    return (
      <div aria-hidden="true" className="space-y-2">
        <Skeleton className="h-14 rounded-full md:h-26 md:rounded-lg" />
        <Skeleton className="mx-auto h-4 w-3/4" />
      </div>
    );
  const stop = props.answerPending;
  const label = stop ? 'Stopp' : 'Senden';
  const active = stop !== null || props.value.trim() !== '';

  function releasedOtherAction(input: 'pointer' | 'space'): boolean {
    const action = pressed.current[input];
    pressed.current[input] = '';
    return action !== '' && action !== label;
  }

  return (
    <form className="space-y-2" onSubmit={props.onSubmit}>
      {props.attachments}
      <Field label={props.label} hideLabel htmlFor={props.id} error={props.error}>
        <div
          className={cn(
            'flex min-w-0 items-end gap-1 rounded-lg max-md:has-[textarea:placeholder-shown]:rounded-full border border-input p-1 focus-field',
            'md:flex-wrap md:gap-2 md:rounded-lg md:px-3 md:pt-3 md:pb-2',
            props.error && 'border-destructive',
          )}
        >
          <div className="flex shrink-0 items-center md:order-2">{props.tools}</div>
          <Textarea
            className="max-h-48 min-h-11 min-w-0 flex-1 resize-none rounded-none border-0 bg-transparent px-1 py-2.5 md:order-first md:min-h-10 md:basis-full md:py-0"
            value={props.value}
            placeholder={props.placeholder}
            onChange={(event) => props.onChange(event.target.value)}
            onKeyDown={props.onKeyDown}
          />
          <div className="ml-auto md:order-last">
            <Button
              type={stop ? 'button' : 'submit'}
              size="icon"
              shape="round-on-phone"
              label={label}
              variant={active ? 'default' : 'ghost'}
              className={cn(!active && 'bg-muted text-muted-foreground', stop?.stopping && 'opacity-50')}
              // Native disabled would drop keyboard focus before Senden returns.
              aria-busy={stop?.stopping || undefined}
              aria-disabled={stop?.stopping || undefined}
              onPointerDown={() => {
                pressed.current.pointer = label;
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && event.repeat) event.preventDefault();
                if (event.key === ' ' && !event.repeat) pressed.current.space = label;
              }}
              onKeyUp={(event) => {
                if (event.key === ' ' && releasedOtherAction('space')) event.preventDefault();
              }}
              onClick={(event) => {
                // Keyboard clicks have detail 0 and leave a held pointer alone.
                if (event.detail > 0 && (releasedOtherAction('pointer') || event.detail > 1))
                  return event.preventDefault();
                if (!stop) return;
                // Stopping can turn this back into a submit button before the click ends.
                event.preventDefault();
                if (!stop.stopping) stop.onStop();
              }}
            >
              {stop ? (
                <Square className={cn('fill-current', stop.stopping && 'animate-live')} />
              ) : (
                <ArrowUp />
              )}
            </Button>
          </div>
        </div>
      </Field>
      <div className="space-y-2 text-center text-xs text-muted-foreground">{props.notes}</div>
    </form>
  );
}
