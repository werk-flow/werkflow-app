import { ArrowUp, Square } from 'lucide-react';
import type { FormEventHandler, KeyboardEventHandler, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

type ComposerProps =
  | { kind: 'loading' }
  | ({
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
    } & ({ kind: 'send' } | { kind: 'stop'; stopping: boolean; onStop: () => void }));

const actionSize = 'size-11 rounded-full md:size-9 md:rounded-md';

/** One field across widths. The tools share its row on phones and sit below the text on desktop. */
export function ChatComposer(props: ComposerProps) {
  if (props.kind === 'loading')
    return (
      <div aria-hidden="true" className="space-y-2">
        <Skeleton className="h-14 rounded-full md:h-26 md:rounded-lg" />
        <Skeleton className="mx-auto h-4 w-3/4" />
      </div>
    );
  return (
    <form className="space-y-2" onSubmit={props.onSubmit}>
      {props.attachments}
      <Field label={props.label} hideLabel htmlFor={props.id} error={props.error}>
        <div
          className={cn(
            'flex min-w-0 items-end gap-1 rounded-lg max-md:has-[textarea:placeholder-shown]:rounded-full border border-input p-1 has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:inset-ring-1 has-[textarea:focus-visible]:inset-ring-ring',
            'md:flex-wrap md:gap-2 md:rounded-lg md:px-3 md:pt-3 md:pb-2',
            props.error && 'border-destructive',
          )}
        >
          <div className="flex shrink-0 items-center md:order-2">{props.tools}</div>
          <Textarea
            className="max-h-48 min-h-11 min-w-0 flex-1 resize-none rounded-none border-0 bg-transparent px-1 py-2.5 focus-visible:shadow-none md:order-first md:min-h-10 md:basis-full md:py-0"
            value={props.value}
            placeholder={props.placeholder}
            onChange={(event) => props.onChange(event.target.value)}
            onKeyDown={props.onKeyDown}
          />
          {/* Changing a stop button into a submit button during a click could send a draft. */}
          <div className="ml-auto md:order-last">
            {props.kind === 'stop' ? (
              <Button
                key="stop"
                type="button"
                size="icon"
                label="Antwort anhalten"
                variant="outline"
                className={actionSize}
                pending={props.stopping}
                onClick={props.onStop}
              >
                <Square />
              </Button>
            ) : (
              <Button
                key="send"
                type="submit"
                size="icon"
                label="Senden"
                variant={props.value.trim() ? 'default' : 'ghost'}
                className={cn(actionSize, !props.value.trim() && 'bg-muted text-muted-foreground')}
              >
                <ArrowUp />
              </Button>
            )}
          </div>
        </div>
      </Field>
      <div className="space-y-2 text-center text-xs text-muted-foreground">{props.notes}</div>
    </form>
  );
}
