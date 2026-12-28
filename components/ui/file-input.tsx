'use client';

import { Paperclip } from 'lucide-react';
import { useId, useRef, useState, type DragEvent } from 'react';

import { Button } from '@/components/ui/button';
import { useFieldContext } from '@/components/ui/field';
import { PlainButton } from '@/components/ui/plain-button';
import { cn } from '@/lib/utils';

type FileInputProps = {
  /** The button text that names what to choose, such as „Bild auswählen“. */
  buttonLabel: string;
  /** The chosen file's name, shown beside the button; null while none is chosen. */
  fileName: string | null;
  onSelect: (file: File | null) => void;
  accept?: string;
  disabled?: boolean | undefined;
  /** From the tablet width up a `FileDropTarget` takes the button's place. The caller takes the files (`useFileDrop`). */
  drop?: { words: string; over: boolean } | undefined;
};

/**
 * One file choice in German. The browser's own file input reads „Choose File
 * No file chosen“ in the browser's language, so it stays hidden: the button
 * opens it and the chosen file's name shows beside it. Inside a `Field` the
 * button carries the control id, so the label names it and an invalid submit
 * focuses it; its accessible name includes both the field label and button text.
 */
export function FileInput({ buttonLabel, fileName, onSelect, accept, disabled, drop }: FileInputProps) {
  const field = useFieldContext();
  const textId = useId();
  const wordsId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const openPicker = () => inputRef.current?.click();
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2', drop && 'w-full')}>
      <Button
        type="button"
        variant="outline"
        // A field worker picks files on the phone: 44 px there, as every field target.

        id={field?.controlId}
        aria-labelledby={field ? `${field.labelId} ${textId}` : undefined}
        aria-describedby={field?.describedBy}
        aria-invalid={field?.invalid || undefined}
        disabled={disabled}
        onClick={openPicker}
        className={drop && 'md:hidden'}
      >
        <span id={textId}>{buttonLabel}</span>
      </Button>
      {fileName && <span className="min-w-0 text-sm wrap-anywhere text-muted-foreground">{fileName}</span>}
      {drop && (
        <FileDropTarget
          words={drop.words}
          over={drop.over}
          disabled={disabled}
          onChoose={openPicker}
          control={{
            wordsId,
            // The hidden button's words come first, so the name says what the choice does.
            labelledBy: `${field?.labelId ?? ''} ${textId} ${wordsId}`.trim(),
            describedBy: field?.describedBy,
            invalid: field?.invalid,
          }}
        />
      )}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          // Choosing the same file again after a reset must fire again.
          event.target.value = '';
          onSelect(file);
        }}
      />
    </div>
  );
}

/** The listeners of an element that takes dropped files. */
export type FileDropHandlers = Record<
  'onDragOver' | 'onDragLeave' | 'onDrop',
  (event: DragEvent<HTMLElement>) => void
>;

/**
 * Takes files dropped on the element that gets `handlers`; every other drag passes. `over` is true while files
 * hover. A disabled element refuses the files, so the browser does not open them in place of the page.
 */
export function useFileDrop({
  onFiles,
  disabled = false,
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
}): { over: boolean; handlers: FileDropHandlers } {
  const [over, setOver] = useState(false);
  return {
    over: over && !disabled,
    handlers: {
      onDragOver: (event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
        setOver(true);
      },
      onDragLeave: (event) => {
        const { relatedTarget } = event;
        if (!(relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget))) setOver(false);
      },
      onDrop: (event) => {
        setOver(false);
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        if (!disabled) onFiles(Array.from(event.dataTransfer.files));
      },
    },
  };
}

/**
 * Shows where a file may be dropped (`useFileDrop`); a click opens the picker. Beside a button it only repeats
 * it for the mouse, so the keyboard and screen readers pass it; as a `control` it stands in the button's place.
 * A phone has nothing to drop and leaves it out.
 */
export function FileDropTarget({
  words,
  over = false,
  disabled,
  onChoose,
  control,
}: {
  /** What to drop, before the blue „auswählen“, such as „Bild hierher ziehen oder“. */
  words: string;
  over?: boolean;
  disabled?: boolean | undefined;
  onChoose: () => void;
  control?: {
    wordsId: string;
    labelledBy: string;
    describedBy: string | undefined;
    invalid: boolean | undefined;
  };
}) {
  return (
    <PlainButton
      tabIndex={control ? undefined : -1}
      aria-hidden={control ? undefined : true}
      aria-labelledby={control?.labelledBy}
      aria-describedby={control?.describedBy}
      aria-invalid={control?.invalid || undefined}
      data-slot="file-drop-target"
      disabled={disabled}
      onClick={onChoose}
      className={cn(
        'hidden h-18 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-input bg-card text-action text-muted-foreground disabled:pointer-events-none disabled:opacity-50 md:flex',
        over ? 'border-muted-foreground bg-accent' : !control?.invalid && 'hover:border-muted-foreground',
        control?.invalid && 'border-destructive',
      )}
    >
      <Paperclip className="size-4 shrink-0" />
      <span id={control?.wordsId}>
        {words} <span className="font-semibold text-primary-text">auswählen</span>
      </span>
    </PlainButton>
  );
}
