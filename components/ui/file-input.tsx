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
};

/**
 * One file choice in German. The browser's own file input reads „Choose File
 * No file chosen“ in the browser's language, so it stays hidden: the button
 * opens it and the chosen file's name shows beside it. Inside a `Field` the
 * button carries the control id, so the label names it and an invalid submit
 * focuses it; its accessible name includes both the field label and button text.
 */
export function FileInput({ buttonLabel, fileName, onSelect, accept, disabled }: FileInputProps) {
  const field = useFieldContext();
  const textId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
      <Button
        type="button"
        variant="outline"
        // A field worker picks files on the phone: 44 px there, as every field target.

        id={field?.controlId}
        aria-labelledby={field ? `${field.labelId} ${textId}` : undefined}
        aria-describedby={field?.describedBy}
        aria-invalid={field?.invalid || undefined}
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        <span id={textId}>{buttonLabel}</span>
      </Button>
      {fileName && <span className="min-w-0 text-sm wrap-anywhere text-muted-foreground">{fileName}</span>}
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
 * Shows where a file may be dropped (`useFileDrop`); a click opens the picker. It only repeats the button beside
 * it for the mouse, so the keyboard and screen readers pass it. A phone has nothing to drop and leaves it out.
 */
export function FileDropTarget({
  words,
  over = false,
  disabled,
  onChoose,
}: {
  /** What to drop, before the blue „auswählen“, such as „Bild hierher ziehen oder“. */
  words: string;
  over?: boolean;
  disabled?: boolean;
  onChoose: () => void;
}) {
  return (
    <PlainButton
      tabIndex={-1}
      aria-hidden="true"
      data-slot="file-drop-target"
      disabled={disabled}
      onClick={onChoose}
      className={cn(
        'hidden h-18 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-input bg-card text-action text-muted-foreground md:flex',
        over ? 'border-muted-foreground bg-accent' : 'hover:border-muted-foreground',
      )}
    >
      <Paperclip className="size-4 shrink-0" />
      <span>
        {words} <span className="font-semibold text-primary-text">auswählen</span>
      </span>
    </PlainButton>
  );
}
