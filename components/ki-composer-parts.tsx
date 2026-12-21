'use client';

import { Camera, Paperclip, Plus } from 'lucide-react';
import { useRef } from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { AI_UPLOAD_LIMITS } from '@/lib/ai/limits';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import type { OrgRole } from '@/lib/roles';
import { KI_DISCLAIMER, KI_NOTES } from '@/lib/ui/ki-notes';

// The parts of the WerkFlow KI composer that its loading view draws too. They live outside
// components/ki/, so the (app) layout, which loads that view lazily, reaches none of the chat's code
// (lib/conventions/app-layout-reaches-no-ki-chat.test.ts).

const ACCEPT = AI_UPLOAD_LIMITS.mimeTypes.join(',');

/** The photos a camera or a photo picker may hand over: the image types the upload takes. */
const PHOTOS = AI_UPLOAD_LIMITS.mimeTypes.filter((type) => type.startsWith('image/')).join(',');

/**
 * A hidden file input its button or menu item opens: the browser's own reads in the browser's language.
 * `camera` asks a phone for its back camera; a desktop opens its file picker, filtered to photos.
 */
function HiddenFilePicker({
  inputRef,
  kind,
  onSelect,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  kind: 'file' | 'photo' | 'camera';
  onSelect: (files: File[]) => void;
}): React.JSX.Element {
  return (
    <input
      ref={inputRef}
      type="file"
      accept={kind === 'file' ? ACCEPT : PHOTOS}
      multiple={kind !== 'camera'}
      capture={kind === 'camera' ? 'environment' : undefined}
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
      onChange={(event) => {
        const files = Array.from(event.target.files ?? []);
        // Choosing the same file again must fire again.
        event.target.value = '';
        onSelect(files);
      }}
    />
  );
}

/**
 * The composer's attachments, as the ki-chat mockups draw them: on a desktop „Datei anhängen“ and „Foto
 * anhängen“; on a phone one „Anhängen“ that offers a file or a photo from the back camera.
 */
export function KiAttachButtons({ onSelect }: { onSelect: (files: File[]) => void }): React.JSX.Element {
  const file = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        label="Datei anhängen"
        className="max-md:hidden"
        onClick={() => file.current?.click()}
      >
        <Paperclip />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        label="Foto anhängen"
        className="max-md:hidden"
        onClick={() => photo.current?.click()}
      >
        <Camera />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon" label="Anhängen" className="md:hidden">
            <Plus />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top">
          <DropdownMenuItem onClick={() => file.current?.click()}>
            <Paperclip />
            Datei anhängen
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => camera.current?.click()}>
            <Camera />
            Foto aufnehmen
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <HiddenFilePicker inputRef={file} kind="file" onSelect={onSelect} />
      <HiddenFilePicker inputRef={photo} kind="photo" onSelect={onSelect} />
      <HiddenFilePicker inputRef={camera} kind="camera" onSelect={onSelect} />
    </>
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
