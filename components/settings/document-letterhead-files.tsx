'use client';

import { useEffect, useRef, useState } from 'react';

import {
  FILE_SLOTS,
  FIRST_PAGE_MISSING,
  FileSlotFrame,
  FileSlots,
  type FileSlot,
} from '@/components/settings/document-parts';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { FileInput, useFileDrop } from '@/components/ui/file-input';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionResult } from '@/lib/action-result';
import { removeCompanyDocumentFile } from '@/lib/company-profile/actions';
import {
  COMPANY_FILE_RULES,
  type CompanyFileKind,
  type StoredCompanyFile,
} from '@/lib/company-profile/profile';
import { uploadCompanyFile } from '@/lib/company-profile/upload-client';
import { uploadRuleFailure } from '@/lib/storage/upload-rules';

const FILE_FAILURES = {
  not_authorized: 'Nur Admins und das Büro können Logo und Briefpapier ändern.',
  organization_changed: 'Inzwischen ist eine andere Organisation aktiv. Lade die Seite neu.',
  file_type_not_allowed: 'Diese Datei passt nicht. Erlaubt sind die genannten Dateitypen.',
  file_too_large: 'Die Datei ist zu groß.',
  file_empty: 'Die Datei ist leer.',
  file_unreadable:
    'Die Datei lässt sich nicht lesen. Speichere sie neu als PNG, JPG oder PDF und lade sie noch einmal hoch.',
  file_missing: 'Die Datei ist nicht vollständig angekommen. Lade sie noch einmal hoch.',
  stationery_first_missing: FIRST_PAGE_MISSING,
  several_files: 'Bitte wähle nur eine Datei aus.',
  file_changed: 'Jemand hat die Datei inzwischen geändert. Lade die Seite neu und prüf sie noch einmal.',
} satisfies Record<string, string>;

const TYPE_LABELS: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/png': 'PNG',
  'image/jpeg': 'JPG',
};

/**
 * A slot's upload or removal and what it shows: a banner when it succeeds, the
 * reason in the slot when it fails. The slot of another organization unmounts
 * on a switch, so a late result of that slot shows nowhere.
 */
function useFileTask() {
  const { showBanner } = useBanner();
  const { run, isPending } = usePendingTask();
  const [failure, setFailure] = useState<string | null>(null);
  const visible = useRef(false);
  useEffect(() => {
    visible.current = true;
    return () => {
      visible.current = false;
    };
  }, []);

  const perform = (task: () => Promise<ActionResult>, success: string, fallback: string) =>
    run(async () => {
      setFailure(null);
      // A lost connection rejects the call; it shows like a refused one.
      const result = await task().catch((): ActionResult => ({ success: false, error: 'request_failed' }));
      // A hidden slot keeps its refusal on return. A banner must stay on the page that issued the write.
      if (!result.success) setFailure(describeFailure(result.error, FILE_FAILURES, fallback));
      else if (visible.current) showBanner({ variant: 'success', message: success });
    });
  return { perform, isPending, failure };
}

/**
 * The attempt key of a removal, bound to the files it removes: pressed again
 * for the same files after a lost answer, it is the same attempt and gets the
 * first result; other files, such as a new upload in their place, are a new
 * attempt that never takes the earlier removal's success for its own.
 */
function useRemovalKey(): (files: readonly (string | null)[]) => string {
  const last = useRef<{ key: string; files: string } | null>(null);
  return (files) => {
    const target = JSON.stringify(files);
    const attempt =
      last.current?.files === target ? last.current : { key: crypto.randomUUID(), files: target };
    last.current = attempt;
    return attempt.key;
  };
}

function LetterheadFile({
  slot,
  organizationId,
  stored,
  alsoRemoves,
  blockedBy,
}: {
  slot: FileSlot;
  organizationId: string;
  stored: StoredCompanyFile | null;
  /** The following pages' file a removal of this slot removes too, or null. */
  alsoRemoves: StoredCompanyFile | null;
  /** Why the slot cannot take a file yet, or null. */
  blockedBy: string | null;
}) {
  const { perform, isPending, failure } = useFileTask();
  const removalKey = useRemovalKey();
  const rule = COMPANY_FILE_RULES[slot.kind];

  const upload = (files: readonly File[]) =>
    void perform(
      async () => {
        const [file] = files;
        if (!file || files.length > 1) return { success: false, error: 'several_files' };
        const refusal = uploadRuleFailure(rule, file.type, file.size);
        if (refusal) return { success: false, error: refusal };
        return uploadCompanyFile(organizationId, slot.kind, file, stored?.storagePath ?? null);
      },
      `${slot.label} wurde gespeichert.`,
      `${slot.label} konnte nicht gespeichert werden. Versuch es noch einmal.`,
    );
  // Only an empty slot takes a dropped file: over a stored one, a slip would replace the stationery. The
  // others refuse it, so the browser does not open the file in place of the page and its unsaved details.
  const { over, handlers } = useFileDrop({
    onFiles: upload,
    disabled: isPending || stored !== null || blockedBy !== null,
  });

  return (
    <FileSlotFrame
      slot={slot}
      status={stored ? `Hinterlegt (${TYPE_LABELS[stored.mimeType] ?? 'Datei'})` : undefined}
      blockedBy={blockedBy}
      pending={isPending}
      error={failure}
      drop={handlers}
    >
      <FileInput
        buttonLabel={stored ? 'Ersetzen' : 'Hochladen'}
        fileName={null}
        accept={rule.mimeTypes.join(',')}
        disabled={isPending}
        drop={stored ? undefined : { words: 'Datei hierher ziehen oder', over }}
        onSelect={(file) => {
          if (file) upload([file]);
        }}
      />
      {stored && (
        <Button
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={() =>
            void perform(
              () =>
                removeCompanyDocumentFile({
                  organizationId,
                  kind: slot.kind,
                  expectedStoragePath: stored.storagePath,
                  expectedFollowingStoragePath: alsoRemoves?.storagePath ?? null,
                  attemptKey: removalKey([stored.storagePath, alsoRemoves?.storagePath ?? null]),
                }),
              `${slot.label} wurde entfernt.`,
              `${slot.label} konnte nicht entfernt werden. Versuch es noch einmal.`,
            )
          }
        >
          Entfernen
        </Button>
      )}
    </FileSlotFrame>
  );
}

/**
 * Logo and stationery: each uploads straight to storage and replaces the
 * stored file the slot shows. The page mounts anew for another organization.
 */
export function DocumentLetterheadFiles({
  organizationId,
  files,
}: {
  organizationId: string;
  files: Record<CompanyFileKind, StoredCompanyFile | null>;
}) {
  return (
    <FileSlots>
      {FILE_SLOTS.map((slot) => (
        <LetterheadFile
          key={slot.kind}
          slot={slot}
          organizationId={organizationId}
          stored={files[slot.kind]}
          alsoRemoves={slot.kind === 'stationery_first' ? files.stationery_following : null}
          blockedBy={
            slot.kind === 'stationery_following' && !files.stationery_first ? FIRST_PAGE_MISSING : null
          }
        />
      ))}
    </FileSlots>
  );
}
