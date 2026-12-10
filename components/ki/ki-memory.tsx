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
import { type SavePersonMemoryResult, savePersonMemory } from '@/lib/ai/memory/actions';
import { PERSON_MEMORY_CAP_BYTES, noteBytes } from '@/lib/ai/memory/note';
import type { PersonMemory, PersonMemoryVersion } from '@/lib/ai/memory/person-memory';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatBerlinDateTime } from '@/lib/utils';

// „Was WerkFlow KI sich merkt“ (werk-flow/werkflow-planning#538): the person
// reads their note, writes it themselves, or takes back a kept version. The
// page follows a save from another tab or an approved card live.

const SAVE_FAILED = 'Die Notiz konnte nicht gespeichert werden. Versuch es noch einmal.';
const SAVE_FAILURES = {
  memory_changed:
    'Die Notiz wurde inzwischen anders gespeichert. Lade die gespeicherte Fassung und ändere sie dann.',
  memory_version_gone: 'Diese Fassung gibt es nicht mehr.',
  memory_too_large: 'Die Notiz ist zu lang. Kürze sie.',
  update_failed: SAVE_FAILED,
};
const SOURCE_LABELS: Record<PersonMemoryVersion['source'], string> = {
  person: 'Von dir geschrieben',
  revert: 'Von dir zurückgeholt',
  ki: `Von ${AI_PRODUCT_NAME}, von dir bestätigt`,
};
const FIELD_ID = 'ki-memory-note';

type Note = PersonMemory & { versions: PersonMemoryVersion[] };

/**
 * What the page reads: the note, and the caller's membership and access that
 * its organization context reads first, so a suspension or a lost membership
 * reads the page again.
 */
const MEMORY_LIVE_TABLES = [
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
function NoteEditor({ organizationId, note }: { organizationId: string; note: Note }): React.JSX.Element {
  const settle = useSettleOnChange(note.version);
  const save = useServerAction(async (input: Parameters<typeof savePersonMemory>[0]) => {
    // Marked before the write: the refreshed note may land before the answer does.
    const since = settle.markChange();
    const result = await savePersonMemory(input).catch(
      (): SavePersonMemoryResult => ({ success: false, error: 'update_failed' }),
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
  const used = Math.ceil((noteBytes(draft) / PERSON_MEMORY_CAP_BYTES) * 100);
  const tooLong = used > 100 ? 'Die Notiz ist zu lang. Kürze sie.' : undefined;

  async function submit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (focusFirstInvalidField({ [FIELD_ID]: tooLong })) return;
    const content = draft;
    // Typing during the save is an edit of the saved text; a refused save leaves the draft edited.
    setEdited(false);
    const result = await save.run({ organizationId, expectedVersion: base.version, content });
    if (result.success) setBase({ content, version: result.version });
    else setEdited(true);
    setFailure(result.success ? null : describeFailure(result.error, SAVE_FAILURES, SAVE_FAILED));
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <Field
        htmlFor={FIELD_ID}
        label="Deine Notiz"
        description={`Eine Sache pro Zeile. Zu ${used} % voll.`}
        error={tooLong}
      >
        <Textarea
          id={FIELD_ID}
          value={draft}
          rows={8}
          onChange={(event) => {
            setDraft(event.target.value);
            setEdited(true);
          }}
        />
      </Field>
      {newer && !save.isPending && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-warning-text">
          <p>Die Notiz wurde inzwischen anders gespeichert.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setBase({ content: note.content, version: note.version });
              setDraft(note.content);
              setEdited(false);
            }}
          >
            Gespeicherte Fassung laden
          </Button>
        </div>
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

/** The kept versions, newest first; each but the current can be taken back. */
function NoteVersions({ organizationId, note }: { organizationId: string; note: Note }): React.JSX.Element {
  const settle = useSettleOnChange(note.version);
  const busy = useBusyIds<string>();
  const [failure, setFailure] = useState<string | null>(null);

  async function restore(version: number): Promise<void> {
    const result = await busy.run(String(version), async () => {
      const since = settle.markChange();
      const saved = await savePersonMemory({
        organizationId,
        expectedVersion: note.version,
        restoreVersion: version,
      }).catch((): SavePersonMemoryResult => ({ success: false, error: 'update_failed' }));
      if (saved.success) await settle(since);
      return saved;
    });
    setFailure(result.success ? null : describeFailure(result.error, SAVE_FAILURES, SAVE_FAILED));
  }

  return (
    <section aria-labelledby="ki-memory-versions" className="space-y-3">
      <SectionTitle as="h2" id="ki-memory-versions">
        Frühere Fassungen
      </SectionTitle>
      <ol className="space-y-3">
        {note.versions.map((kept) => (
          <li key={kept.version} className="space-y-2 rounded-lg border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {formatBerlinDateTime(kept.createdAt)} · {SOURCE_LABELS[kept.source]}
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
            description="Sag im Chat zum Beispiel: „Merk dir, dass ich Angebote immer mit Skonto schreibe.“ Oder schreib die Notiz hier selbst."
          />
        )}
        <NoteEditor organizationId={organizationId} note={note} />
        {note.versions.length > 0 && <NoteVersions organizationId={organizationId} note={note} />}
      </StaleRegion>
    </>
  );
}
