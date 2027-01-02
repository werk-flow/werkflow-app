'use client';

import { useState } from 'react';

import { MEMORY_FORM } from '@/components/ki/memory-form';
import type { RealtimeTable } from '@/components/realtime/realtime-provider';
import { KNOWLEDGE } from '@/components/settings/ki-organization-memory-copy';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { FormLayout } from '@/components/shared/form-layout';
import { AreaFormGroup, AreaReadGroup } from '@/components/shared/area-form';
import { AreaTextRow } from '@/components/shared/area-text-row';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { ListRow } from '@/components/ui/list-row';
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
  memory_too_large: `${noun} ist zu lang. Kürze ${noun === PERSON_NOTE.noun ? 'sie' : 'ihn'}.`,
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

type NoteProps = { note: Note; onSave: NoteSave; copy: NoteCopy };

/**
 * The note's text, which the person edits and saves over the version they
 * saw. A note saved elsewhere replaces a draft nobody touched; a draft being
 * edited stays, says that the note changed, and its save is refused as stale.
 */
function useNoteEditor({ note, onSave, copy }: NoteProps, settings?: { saved: () => void }) {
  const { showBanner } = useBanner();
  const settle = useSettleOnChange(note.version);
  const failures = saveFailures(copy.noun);
  const save = useServerAction(async (input: { expectedVersion: number; content: string }) => {
    // Marked before the write: the refreshed note may land before the answer does.
    const since = settle.markChange();
    const result = await onSave(input).catch(
      (): SaveMemoryResult => ({ success: false, error: 'update_failed' }),
    );
    if (result.success && (await settle.confirmChange(since))) settings?.saved();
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
    // Typing during the save is an edit of the saved text; a refused save leaves the draft edited.
    setEdited(false);
    if (draft === base.content) {
      setFailure(null);
      if (newer) showBanner({ variant: 'success', message: 'Die neuere Fassung wurde geladen.' });
      else if (settings) settings.saved();
      else showBanner({ variant: 'success', message: 'Die Notiz ist gespeichert.' });
      return;
    }
    const result = await save.run({ expectedVersion: base.version, content: draft });
    if (result.success) setBase({ content: draft, version: result.version });
    else setEdited(true);
    setFailure(result.success ? null : describeFailure(result.error, failures, failures.update_failed));
  }

  const description = `Eine Sache pro Zeile. Zu ${used} % voll.`;
  const input = (
    <Textarea
      id={copy.id}
      value={draft}
      rows={8}
      className={settings ? 'field-sizing-fixed' : ''}
      onChange={(event) => {
        setDraft(event.target.value);
        setEdited(true);
      }}
    />
  );
  const field = settings ? (
    <Field
      density="form"
      hideLabel
      htmlFor={copy.id}
      label={copy.label}
      description={description}
      error={tooLong}
    >
      {input}
    </Field>
  ) : (
    <Field htmlFor={copy.id} label={copy.label} description={description} error={tooLong}>
      {input}
    </Field>
  );
  const feedback = newer && !save.isPending && (
    <ChangedElsewhere
      noun={copy.noun}
      onLoad={() => {
        setBase({ content: note.content, version: note.version });
        setDraft(note.content);
        setEdited(false);
      }}
    />
  );
  return { field, feedback, pending: save.isPending, submit, failure };
}

/** The settings form keeps its own frame around the shared note editor. */
export function NoteEditor(props: NoteProps): React.JSX.Element {
  const { showBanner } = useBanner();
  const editor = useNoteEditor(props, {
    saved: () => showBanner({ variant: 'success', message: 'Der Text wurde gespeichert.' }),
  });
  return (
    <AreaFormGroup
      title={props.copy.label}
      state={{
        kind: 'ready',
        sections: [{ fields: editor.field }],
        onSubmit: (event) => void editor.submit(event),
        submit: { label: KNOWLEDGE.submit, pending: editor.pending },
        feedback: editor.feedback,
        error: editor.failure,
      }}
    />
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

/** The settings section carries its own heading. On the personal page FormLayout provides it. */
export function NoteVersions(props: NoteProps): React.JSX.Element {
  return (
    <AreaReadGroup title={KNOWLEDGE.versions}>
      <VersionList {...props} />
    </AreaReadGroup>
  );
}

/** The kept versions, newest first. Restoring one never submits the editor's draft. */
function VersionList({ note, onSave, copy, personal }: NoteProps & { personal?: boolean }) {
  const settle = useSettleOnChange(note.version);
  const failures = saveFailures(copy.noun);
  const busy = useBusyIds<string>();
  const { showBanner } = useBanner();
  const [failure, setFailure] = useState<string | null>(null);

  async function restore(version: number): Promise<void> {
    const result = await busy.run(String(version), async () => {
      const since = settle.markChange();
      const saved = await onSave({ expectedVersion: note.version, restoreVersion: version }).catch(
        (): SaveMemoryResult => ({ success: false, error: 'update_failed' }),
      );
      if (saved.success && (await settle.confirmChange(since)) && !personal)
        showBanner({ variant: 'success', message: 'Die Fassung wurde zurückgeholt.' });
      return saved;
    });
    setFailure(result.success ? null : describeFailure(result.error, failures, failures.update_failed));
  }

  return (
    <>
      <ol className={personal ? 'space-y-3' : 'divide-y'}>
        {note.versions.map((kept) => {
          const meta = `${formatBerlinDateTime(kept.createdAt)} · ${copy.sources[kept.source]}`;
          const action =
            kept.version === note.version ? (
              <p className="text-sm text-muted-foreground">Aktuell</p>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                pending={busy.isBusy(String(kept.version))}
                onClick={() => void restore(kept.version)}
              >
                Zurückholen
              </Button>
            );
          if (!personal)
            return (
              <AreaTextRow key={kept.version} meta={meta} status={action}>
                {kept.content || '(leer)'}
              </AreaTextRow>
            );
          return (
            <ListRow key={kept.version} variant="panel" asChild>
              <li>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-muted-foreground">{meta}</p>
                    {action}
                  </div>
                  <p className="text-sm break-words whitespace-pre-wrap">{kept.content || '(leer)'}</p>
                </div>
              </li>
            </ListRow>
          );
        })}
      </ol>
      <ErrorText>{failure}</ErrorText>
    </>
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
  // The listener stays outside the branch: a later save reads a failed region again.
  return (
    <>
      <LiveRouteRefresh tables={MEMORY_LIVE_TABLES} />
      {shown ? (
        <MemoryContent organizationId={organizationId} note={shown} stale={note === null} />
      ) : (
        <FormLayout header={MEMORY_FORM.header} state={MEMORY_FORM.failed} />
      )}
    </>
  );
}

/** The loaded note: the intro, its editor and its versions, marked stale after a failed read. */
function MemoryContent({
  organizationId,
  note,
  stale,
}: {
  organizationId: string;
  note: Note;
  stale: boolean;
}): React.JSX.Element {
  const save: NoteSave = (input) => savePersonMemory({ organizationId, ...input });
  const { refresh } = useRouterRefresh();
  const props = { note, onSave: save, copy: PERSON_NOTE };
  const editor = useNoteEditor(props);
  const fields = (
    <>
      <p className="text-sm text-muted-foreground">{MEMORY_FORM.intro}</p>
      {note.versions.length === 0 && (
        <EmptyState
          title="Noch keine Notiz"
          reason="Du hast dir noch nichts merken lassen."
          nextStep="Sag im Chat zum Beispiel: „Merk dir, dass ich Angebote immer mit Skonto schreibe.“ Oder schreib die Notiz hier selbst."
        />
      )}
      {editor.field}
    </>
  );
  const sections = [{ title: MEMORY_FORM.personal, fields }];
  if (note.versions.length > 0)
    sections.push({
      title: MEMORY_FORM.versions,
      fields: <VersionList {...props} personal />,
    });
  return (
    <FormLayout
      header={MEMORY_FORM.header}
      cancel={false}
      state={{
        kind: 'ready',
        sections,
        onSubmit: (event) => void editor.submit(event),
        submit: { label: MEMORY_FORM.submit, pending: editor.pending },
        feedback: editor.feedback,
        error: editor.failure,
        stale: { stale, onRetry: async () => refresh() },
      }}
    />
  );
}
