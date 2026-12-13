'use client';

import { BookmarkCheck } from 'lucide-react';
import { useState } from 'react';

import type { RealtimeTable } from '@/components/realtime/realtime-provider';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { Textarea } from '@/components/ui/textarea';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { type SaveMemoryResult, savePersonMemory } from '@/lib/ai/memory/actions';
import { PERSON_MEMORY_CAP_BYTES, noteBytes } from '@/lib/ai/memory/note';
import type { PersonMemory, PersonMemoryVersion } from '@/lib/ai/memory/person-memory';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatBerlinDateTime } from '@/lib/utils';

// „Was WerkFlow KI sich merkt“ (werk-flow/werkflow-planning#538): the person
// reads their note, writes it themselves, or takes back a kept version. The
// page follows a save from another tab or an approved card live. The settings
// page of the organization's memory (#539) edits its documents with the same
// editor and versions.

export type Note = PersonMemory & { versions: PersonMemoryVersion[] };

/** How a page saves its note: new text, or a kept version back, over the version it saw. */
type NoteSave = (
  input: { expectedVersion: number; content: string } | { expectedVersion: number; restoreVersion: number },
) => Promise<SaveMemoryResult>;

/** What a page calls its note: the field's id and label, the note's cap, its noun and its sources. */
export type NoteCopy = {
  id: string;
  label: string;
  cap: number;
  /** „Die Notiz“, as the messages start. */
  noun: string;
  sources: Record<PersonMemoryVersion['source'], string>;
};

const PERSON_NOTE: NoteCopy = {
  id: 'ki-memory-note',
  label: 'Deine Notiz',
  cap: PERSON_MEMORY_CAP_BYTES,
  noun: 'Die Notiz',
  sources: {
    person: 'Von dir geschrieben',
    revert: 'Von dir zurückgeholt',
    ki: `Von ${AI_PRODUCT_NAME}, von dir bestätigt`,
  },
};

const saveFailures = (noun: string) => ({
  memory_changed: `${noun} wurde inzwischen anders gespeichert. Lade die gespeicherte Fassung und ändere sie dann.`,
  memory_version_gone: 'Diese Fassung gibt es nicht mehr.',
  memory_too_large: `${noun} ist zu lang. Kürze sie.`,
  update_failed: `${noun} konnte nicht gespeichert werden. Versuch es noch einmal.`,
});

/**
 * What the page reads: the note, and the caller's membership and access that
 * its organization context reads first, so a suspension or a lost membership
 * reads the page again.
 */
export const MEMORY_LIVE_TABLES = [
  'ai_memories',
  'organization_members',
  'employee_records',
  'personnel_access_lifecycles',
  'personnel_onboarding_requirements',
] as const satisfies readonly RealtimeTable[];

/**
 * The note's text, which the person edits and saves over the version they
 * saw. A note saved elsewhere replaces a draft nobody touched; a draft being
 * edited stays, says that the note changed, and its save is refused as stale.
 */
export function NoteEditor({
  note,
  onSave,
  copy,
}: {
  note: Note;
  onSave: NoteSave;
  copy: NoteCopy;
}): React.JSX.Element {
  const settle = useSettleOnChange(note.version);
  const failures = saveFailures(copy.noun);
  const save = useServerAction(async (input: { expectedVersion: number; content: string }) => {
    // Marked before the write: the refreshed note may land before the answer does.
    const since = settle.markChange();
    const result = await onSave(input).catch(
      (): SaveMemoryResult => ({ success: false, error: 'update_failed' }),
    );
    if (result.success) await settle(since);
    return result;
  });
  const [base, setBase] = useState({ content: note.content, version: note.version });
  const [draft, setDraft] = useState(note.content);
  // Whether the person typed since the draft last matched a saved note: only an untouched draft
  // follows a note saved elsewhere, whatever its text, and a refused save keeps the typing.
  const [edited, setEdited] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // Only a newer note counts: an older render landing after the own save's answer changes nothing.
  const newer = note.version > base.version;
  // While the own save runs, its answer decides the base.
  if (newer && !save.isPending && !edited) {
    setBase({ content: note.content, version: note.version });
    setDraft(note.content);
  }
  const used = Math.ceil((noteBytes(draft) / copy.cap) * 100);
  const tooLong = used > 100 ? failures.memory_too_large : undefined;

  async function submit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (focusFirstInvalidField({ [copy.id]: tooLong })) return;
    const content = draft;
    // Typing during the save is an edit of the saved text; a refused save leaves the draft edited.
    setEdited(false);
    const result = await save.run({ expectedVersion: base.version, content });
    if (result.success) setBase({ content, version: result.version });
    else setEdited(true);
    setFailure(result.success ? null : describeFailure(result.error, failures, failures.update_failed));
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <Field
        htmlFor={copy.id}
        label={copy.label}
        description={`Eine Sache pro Zeile. Zu ${used} % voll.`}
        error={tooLong}
      >
        <Textarea
          id={copy.id}
          value={draft}
          rows={8}
          onChange={(event) => {
            setDraft(event.target.value);
            setEdited(true);
          }}
        />
      </Field>
      {newer && !save.isPending && (
        <ChangedElsewhere
          noun={copy.noun}
          onLoad={() => {
            setBase({ content: note.content, version: note.version });
            setDraft(note.content);
            setEdited(false);
          }}
        />
      )}
      <div className="flex justify-end">
        <Button type="submit" pending={save.isPending}>
          Speichern
        </Button>
      </div>
      <ErrorText>{failure}</ErrorText>
    </form>
  );
}

/** Says that the note was saved elsewhere while the person edits it, and loads the saved text. */
function ChangedElsewhere({ noun, onLoad }: { noun: string; onLoad: () => void }): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-warning-text">
      <p>{noun} wurde inzwischen anders gespeichert.</p>
      <Button type="button" variant="outline" size="sm" onClick={onLoad}>
        Gespeicherte Fassung laden
      </Button>
    </div>
  );
}

/** The kept versions, newest first; each but the current can be taken back. */
export function NoteVersions({
  note,
  onSave,
  copy,
}: {
  note: Note;
  onSave: NoteSave;
  copy: NoteCopy;
}): React.JSX.Element {
  const settle = useSettleOnChange(note.version);
  const failures = saveFailures(copy.noun);
  const busy = useBusyIds<string>();
  const [failure, setFailure] = useState<string | null>(null);

  async function restore(version: number): Promise<void> {
    const result = await busy.run(String(version), async () => {
      const since = settle.markChange();
      const saved = await onSave({ expectedVersion: note.version, restoreVersion: version }).catch(
        (): SaveMemoryResult => ({ success: false, error: 'update_failed' }),
      );
      if (saved.success) await settle(since);
      return saved;
    });
    setFailure(result.success ? null : describeFailure(result.error, failures, failures.update_failed));
  }

  return (
    <section aria-labelledby={`${copy.id}-versions`} className="space-y-3">
      <SectionTitle as="h2" id={`${copy.id}-versions`}>
        Frühere Fassungen
      </SectionTitle>
      <ol className="space-y-3">
        {note.versions.map((kept) => (
          <li key={kept.version} className="space-y-2 rounded-lg border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {formatBerlinDateTime(kept.createdAt)} · {copy.sources[kept.source]}
              </p>
              {kept.version === note.version ? (
                <p className="text-sm text-muted-foreground">Aktuell</p>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  pending={busy.isBusy(String(kept.version))}
                  onClick={() => void restore(kept.version)}
                >
                  Zurückholen
                </Button>
              )}
            </div>
            <p className="text-sm break-words whitespace-pre-wrap">{kept.content || '(leer)'}</p>
          </li>
        ))}
      </ol>
      <ErrorText>{failure}</ErrorText>
    </section>
  );
}

/**
 * The page's content. `note` is null when the route's read failed: before any
 * note loaded that is the region's load error; after one, the last note and
 * the draft stay, marked as possibly outdated, until a read succeeds again.
 */
export function KiMemory({
  organizationId,
  note,
}: {
  organizationId: string;
  note: Note | null;
}): React.JSX.Element {
  const [shown, setShown] = useState(note);
  if (note && note !== shown) setShown(note);
  const { refresh } = useRouterRefresh();
  // The listener stays outside the branch: a later save reads a failed region again.
  return (
    <div className="space-y-6">
      <LiveRouteRefresh tables={MEMORY_LIVE_TABLES} />
      {shown ? (
        <MemoryContent organizationId={organizationId} note={shown} stale={note === null} onRetry={refresh} />
      ) : (
        <RegionLoadError title="Die Notiz konnte nicht geladen werden">
          Sie ist gerade nicht erreichbar. Versuch es in einem Moment noch einmal.
        </RegionLoadError>
      )}
    </div>
  );
}

/** The loaded note: the intro, its editor and its versions, marked stale after a failed read. */
function MemoryContent({
  organizationId,
  note,
  stale,
  onRetry,
}: {
  organizationId: string;
  note: Note;
  stale: boolean;
  onRetry: () => void;
}): React.JSX.Element {
  const save: NoteSave = (input) => savePersonMemory({ organizationId, ...input });
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Das merkt sich {AI_PRODUCT_NAME} über dich und deine Arbeit, nur für diesen Betrieb. Nur du siehst es.{' '}
        {AI_PRODUCT_NAME} ändert die Notiz erst, wenn du es im Chat bestätigst.
      </p>
      <StaleRegion stale={stale} onRetry={async () => onRetry()} className="space-y-6">
        {note.versions.length === 0 && (
          <EmptyState
            icon={BookmarkCheck}
            title="Noch keine Notiz"
            reason="Du hast dir noch nichts merken lassen."
            nextStep="Sag im Chat zum Beispiel: „Merk dir, dass ich Angebote immer mit Skonto schreibe.“ Oder schreib die Notiz hier selbst."
          />
        )}
        <NoteEditor note={note} onSave={save} copy={PERSON_NOTE} />
        {note.versions.length > 0 && <NoteVersions note={note} onSave={save} copy={PERSON_NOTE} />}
      </StaleRegion>
    </>
  );
}
