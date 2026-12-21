'use client';

import { ChatComposer } from '@/components/shared/chat-composer';
import { memo, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import type { OrgRole } from '@/lib/roles';
import { KI_DISCLAIMER, KI_NOTES } from '@/lib/ui/ki-notes';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { readDraft, subscribeDrafts, writeDraft } from '@/lib/ai/chat-drafts';
import type { AiUploadedFile } from '@/lib/ai/files/types';
import { KiAttachButtons, KiAttachmentList, useKiUploads } from './ki-attachments';

// The composer stays mounted while the person switches threads (brief
// non-negotiable 8); its drafts live in lib/ai/chat-drafts.ts.

const COMPOSER_ID = 'ki-composer';

/** Hands the person back to the composer, its draft as it was: „Ändern“ on a card. */
export function focusKiComposer(): void {
  const input = document.getElementById(COMPOSER_ID);
  if (input) input.focus();
}

/** Enter sends on a keyboard with a mouse; on a phone it starts a new line. */
function sendsOnEnter(event: React.KeyboardEvent<HTMLTextAreaElement>): boolean {
  return (
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.nativeEvent.isComposing &&
    window.matchMedia('(pointer: fine)').matches
  );
}

/** The composer's refusals, each once. */
function ComposerNotes({ errors }: { errors: readonly (string | null)[] }): React.JSX.Element {
  return (
    <>{[...new Set(errors)].map((message) => message && <ErrorText key={message}>{message}</ErrorText>)}</>
  );
}

/**
 * The role's line that WerkFlow KI can be wrong and what it changes, with „Hinweise“, which opens the
 * role's notes (lib/ui/ki-notes.ts).
 */
export function KiDisclaimer({ role }: { role: OrgRole }): React.JSX.Element {
  return (
    <>
      {KI_DISCLAIMER[role]}{' '}
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="link" size="sm" className="h-auto md:h-auto px-0 text-xs">
            Hinweise
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 text-left text-sm" aria-label={`Hinweise zu ${AI_PRODUCT_NAME}`}>
          <ul className="list-disc space-y-2 pl-4">
            {KI_NOTES[role].map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    </>
  );
}

type ComposerProps = {
  /** The sessionStorage key of the open thread's draft. */
  draft: string;
  /** An answer is being written: the composer keeps the draft, and the answer offers its Stopp. */
  running: boolean;
  error: string | null;
  /** The field's hint: on the desktop's start it names what the chat prepares, elsewhere it asks for a question. */
  placeholder: string;
  /** Sends the text and files of the draft under `draft`; the composer has already cleared it. */
  onSend: (text: string, draft: string, uploads: readonly AiUploadedFile[]) => void;
};

/** The composer owns the draft's uploads. */
export function useKiComposer({ organizationId, ...props }: ComposerProps & { organizationId: string }) {
  const files = useKiUploads(organizationId, props.draft);
  return <KiComposer {...props} files={files} />;
}

const KiComposer = memo(function KiComposer({
  files,
  draft,
  running,
  error,
  placeholder,
  onSend,
}: ComposerProps & { files: ReturnType<typeof useKiUploads> }): React.JSX.Element {
  const text = useSyncExternalStore(
    subscribeDrafts,
    () => readDraft(draft),
    () => '',
  );
  const [missing, setMissing] = useState(false);

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    // While an answer runs, the composer only keeps the draft; the answer offers its Stopp.
    if (running) return;
    if (!text.trim()) {
      setMissing(true);
      focusFirstInvalidField({ [COMPOSER_ID]: 'missing' });
      return;
    }
    const uploads = files.take();
    if (!uploads) return;
    setMissing(false);
    writeDraft(draft, '');
    onSend(text.trim(), draft, uploads);
  }

  return (
    <ChatComposer
      kind="send"
      answerPending={running}
      onSubmit={submit}
      attachments={
        <KiAttachmentList
          uploads={files.uploads}
          uploading={files.uploading}
          onRemove={files.remove}
          onCancel={files.cancel}
        />
      }
      tools={<KiAttachButtons onSelect={files.add} />}
      id={COMPOSER_ID}
      label={`Nachricht an ${AI_PRODUCT_NAME}`}
      error={missing && !text.trim() ? 'Schreib zuerst eine Nachricht.' : undefined}
      value={text}
      placeholder={placeholder}
      onChange={(value) => {
        setMissing(false);
        writeDraft(draft, value);
      }}
      onKeyDown={(event) => {
        if (running || !sendsOnEnter(event)) return;
        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
      }}
      notes={<ComposerNotes errors={[files.error, error]} />}
    />
  );
});
