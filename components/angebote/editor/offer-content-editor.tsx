'use client';

import { Plus, Save, TriangleAlert } from 'lucide-react';
import { useState, type SetStateAction } from 'react';

import { move } from '@/components/arbeitsvorlagen/work-template-editor-shared';
import { InvoiceTotals } from '@/components/rechnungen/invoice-totals';
import { FormBody } from '@/components/shared/form-body';
import { AREA_COLUMN } from '@/components/shared/page-shell';
import { SectionTitle } from '@/components/shared/section-title';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { useUserProfile } from '@/components/user/user-profile-context';
import { useHydrated } from '@/hooks/use-hydrated';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { InvoiceLineSourceKind } from '@/lib/invoices/line-sources';
import {
  contentFormOf,
  contentLimitSentence,
  liveContentFigures,
  parseContentForm,
  type SectionForm,
  type PositionForm,
} from '@/lib/offers/content-form';
import type { OfferCalculation } from '@/lib/offers/calculation';
import type { OfferWithCosts } from '@/lib/offers/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { useOfferKiStart } from '../offer-ki';
import { useReportOfferUnsaved } from '../offer-unsaved';
import { readContentSaveAttempt, saveTrackedContent } from './content-save-attempt';
import { OfferCalculationPanel } from './offer-calculation-panel';
import { OfferSectionFields } from './offer-section-fields';

const SAVE_FAILED = 'Die Positionen konnten nicht gespeichert werden. Versuche es erneut.';
const CONTENT_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  save_failed: SAVE_FAILED,
  invalid_input: 'Eine Angabe passt nicht. Prüfe Mengen und Preise und speichere erneut.',
  offer_changed:
    'Jemand hat die Positionen gerade geändert. Lade die aktuelle Fassung mit „Neu laden“, deine Eingaben gehen dabei verloren.',
  offer_not_editable: 'Das Angebot ist kein Entwurf mehr. Seine Positionen kannst du nicht mehr ändern.',
  offer_not_found: 'Das Angebot gibt es nicht mehr.',
};

/** The sentence of a failed save; another session's newer content replaces untouched text by itself. */
function failureSentence(error: string | null, edited: boolean): string {
  if (error === 'offer_changed' && !edited) {
    return 'Jemand hat die Positionen gerade geändert. Du siehst jetzt die aktuelle Fassung.';
  }
  return error ? describeFailure(error, CONTENT_FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED;
}

export type OfferPickKind = InvoiceLineSourceKind | 'package';
export type OfferPickHandler = (kind: OfferPickKind, name: string) => (failure?: string) => void;

type Draft = {
  userId: string | null;
  sections: SectionForm[];
  notInserted: Array<{ picker: string; message: string }>;
  saveError: string | null;
  /** The content version the text was filled from; the save names it. */
  baseVersion: number;
  /** The version this tab's last save stored: its render is no other session's change. */
  savedVersion: number;
  /** Typed since the last load, or not yet saved. */
  edited: boolean;
  /** One per change: only a repeat of the same press answers with the first save. */
  attemptKey: string;
  /** This form was reconstructed without the original request's content. */
  restoredAttempt: ReturnType<typeof readContentSaveAttempt>;
  /**
   * Untouched text that catalog picks hold while their prices are read: the
   * attempt key it had and how many picks hold it. When the last of them adds
   * nothing and nothing changed since, the text is untouched again.
   */
  held: { key: string; picks: number } | null;
};

type CatalogPickHold = Pick<Draft, 'attemptKey'> & { picker: string };
type SavedAttempt = Awaited<ReturnType<typeof saveTrackedContent>>['attempt'];

function catalogPickerKey(section: SectionForm, kind: OfferPickKind): string {
  return `${section.key}/${kind}`;
}

function contentDraftOf(
  offer: OfferWithCosts,
  userId: string | null,
  keyPrefix = crypto.randomUUID(),
): Draft {
  const restoredAttempt = userId ? readContentSaveAttempt({ offerId: offer.id, userId }) : null;
  return {
    userId,
    sections: contentFormOf(offer.sections, keyPrefix),
    notInserted: [],
    saveError: null,
    baseVersion: offer.contentVersion,
    savedVersion: offer.contentVersion,
    edited: false,
    attemptKey: restoredAttempt?.attemptKey ?? crypto.randomUUID(),
    restoredAttempt,
    held: null,
  };
}

/** Hydrating identity never replaces text, notices, errors or pending picks. */
function withDraftOwner(draft: Draft, owner: { offerId: string; userId: string | null }): Draft {
  const restoredAttempt =
    !draft.edited && owner.userId
      ? readContentSaveAttempt({ offerId: owner.offerId, userId: owner.userId })
      : null;
  return {
    ...draft,
    userId: owner.userId,
    restoredAttempt,
    attemptKey: restoredAttempt?.attemptKey ?? draft.attemptKey,
  };
}

/** Reconstructed text cannot claim the original request's key before that request commits. */
function restoredSaveRefusal(draft: Draft, contentVersion: number): string | null {
  const restored = draft.restoredAttempt;
  return restored &&
    restored.attemptKey === draft.attemptKey &&
    contentVersion <= restored.expectedContentVersion
    ? SAVE_FAILED
    : null;
}

/** Append by the original Titel's identity, or name every Position that could not be inserted. */
function appendCatalogPositions(
  current: Draft,
  section: SectionForm,
  kind: OfferPickKind,
  positions: PositionForm[],
): Draft {
  if (!current.sections.some((entry) => entry.key === section.key)) {
    const names = positions.map((position) => `„${position.name}“`).join(', ');
    return {
      ...current,
      notInserted: [
        ...current.notInserted,
        {
          picker: catalogPickerKey(section, kind),
          message: `${names} nicht eingefügt: Der ursprüngliche Titel „${section.title}“ wurde entfernt oder neu geladen. Füge die Auswahl im gewünschten Titel erneut hinzu.`,
        },
      ],
    };
  }
  return {
    ...current,
    saveError: null,
    sections: current.sections.map((entry) =>
      entry.key === section.key ? { ...entry, positions: [...entry.positions, ...positions] } : entry,
    ),
    edited: true,
    attemptKey: crypto.randomUUID(),
    held: null,
  };
}

/** Starting a picker clears only its own previous notice, and holds untouched content until its read ends. */
function holdCatalogPick(current: Draft, pick: CatalogPickHold, holdsUntouched: boolean): Draft {
  if (current.attemptKey !== pick.attemptKey && current.held?.key !== pick.attemptKey) return current;
  const picks = current.held?.key === pick.attemptKey ? current.held.picks : 0;
  return {
    ...current,
    notInserted: current.notInserted.filter((notice) => notice.picker !== pick.picker),
    ...(holdsUntouched ? { edited: true, held: { key: pick.attemptKey, picks: picks + 1 } } : {}),
  };
}

/** Failed reads remain visible even after their picker was removed or its content refreshed. */
function releaseCatalogPick(current: Draft, pick: CatalogPickHold, failure: string | undefined): Draft {
  const next = failure
    ? { ...current, notInserted: [...current.notInserted, { picker: pick.picker, message: failure }] }
    : current;
  const { held } = next;
  if (!held || held.key !== pick.attemptKey) return next;
  return held.picks > 1
    ? { ...next, held: { key: pick.attemptKey, picks: held.picks - 1 } }
    : { ...next, edited: false, held: null };
}

/** An own save adopts stored values but keeps Titel identities for reads still pending. */
function useContentDraft(offer: OfferWithCosts, saving: boolean) {
  const { profile } = useUserProfile();
  const userId = profile?.id ?? null;
  const [draft, setDraft] = useState(() => contentDraftOf(offer, userId));
  const newer = offer.contentVersion > draft.baseVersion;
  if (draft.userId !== userId) setDraft(withDraftOwner(draft, { offerId: offer.id, userId }));
  else if (newer && offer.contentVersion === draft.savedVersion) {
    const stored = contentFormOf(offer.sections);
    setDraft({
      ...draft,
      baseVersion: draft.savedVersion,
      sections: draft.edited
        ? draft.sections
        : stored.map((section, index) => ({
            ...section,
            key: draft.sections[index]?.key ?? section.key,
          })),
    });
  } else if (newer && !draft.edited)
    setDraft({
      ...contentDraftOf(offer, userId),
      notInserted: draft.notInserted,
      saveError: draft.saveError,
    });
  return {
    draft,
    error: draft.saveError,
    setError: (saveError: string | null) => setDraft((current) => ({ ...current, saveError })),
    notice: draft.notInserted.map((entry) => entry.message).join(' '),
    newerElsewhere: newer && draft.edited && !saving,
    addCatalog: (section: SectionForm, kind: OfferPickKind, positions: PositionForm[]) =>
      setDraft((current) => appendCatalogPositions(current, section, kind, positions)),
    /** An update of the current text: an article's price arrives after other edits may have landed. */
    edit: (next: SetStateAction<SectionForm[]>) =>
      setDraft((current) => ({
        ...current,
        sections: typeof next === 'function' ? next(current.sections) : next,
        edited: true,
        attemptKey: crypto.randomUUID(),
        held: null,
      })),
    /**
     * A catalog pick counts as an own change while its price is read, so another
     * session's content cannot move its Titel meanwhile. The answer releases it:
     * after a read that added nothing, untouched text is untouched again.
     */
    hold: (section: SectionForm, kind: OfferPickKind, name: string) => {
      const pick = {
        attemptKey: draft.held?.key ?? draft.attemptKey,
        picker: catalogPickerKey(section, kind),
      };
      const holdsUntouched = !draft.edited || draft.held?.key === pick.attemptKey;
      setDraft((current) => holdCatalogPick(current, pick, holdsUntouched));
      return (failure?: string) =>
        setDraft((current) =>
          releaseCatalogPick(
            current,
            pick,
            failure ? `„${name}“ unter Titel „${section.title}“ nicht eingefügt: ${failure}` : undefined,
          ),
        );
    },
    /** A replay confirms an earlier request, not the current reconstructed text. */
    saved: (attempt: SavedAttempt, contentVersion: number) =>
      setDraft((current) => {
        if (attempt.userId && current.userId !== attempt.userId) return current;
        const restored = current.restoredAttempt;
        const replayed =
          restored !== null &&
          restored.attemptKey === attempt.attemptKey &&
          restored.expectedContentVersion === attempt.expectedContentVersion;
        return {
          ...current,
          savedVersion: replayed ? current.savedVersion : contentVersion,
          ...(current.attemptKey === attempt.attemptKey
            ? {
                attemptKey: crypto.randomUUID(),
                restoredAttempt: null,
                ...(replayed ? {} : { edited: false, held: null }),
              }
            : {}),
        };
      }),
    // New keys: an article pick still pending targets a Titel of the discarded text, which no longer exists.
    reload: () => setDraft(contentDraftOf(offer, userId, `reload-${crypto.randomUUID()}`)),
  };
}

/** Keys for added Titel and Positionen, stable while the editor is open. */
function useNewKey(): () => string {
  const [next, setNext] = useState(0);
  return () => {
    setNext((key) => key + 1);
    return `new-${next}`;
  };
}

/**
 * „Titel und Positionen“ of an offer in „Entwurf“. The amounts follow every
 * keystroke through the same rule the server stores them by; „Speichern“
 * sends the whole content against the content version it was filled from,
 * and a save another session made meanwhile refuses it instead of being
 * overwritten.
 */
export function OfferContentEditor({ offer }: { offer: OfferWithCosts }) {
  const { showBanner } = useBanner();
  // The saved content is on screen once the page renders the content version the save answered.
  const settle = useSettleOnChange(offer.contentVersion);
  const { run, isPending: pending } = usePendingTask();
  const { draft, error, setError, notice, newerElsewhere, edit, addCatalog, hold, saved, reload } =
    useContentDraft(offer, pending);
  useReportOfferUnsaved(draft.edited);
  const [attempted, setAttempted] = useState(false);
  const parsed = parseContentForm(draft.sections);
  const errors = attempted && !parsed.ok ? parsed.errors : {};
  const figures = liveContentFigures(draft.sections);
  const newKey = useNewKey();

  const submit = () => {
    setAttempted(true);
    if (!parsed.ok) {
      focusFirstInvalidField(parsed.errors);
      return;
    }
    const refusal = contentLimitSentence(parsed.sections) ?? restoredSaveRefusal(draft, offer.contentVersion);
    if (refusal) {
      setError(refusal);
      return;
    }
    void run(async () => {
      setError(null);
      const since = settle.markChange();
      const result = await saveTrackedContent({
        offerId: offer.id,
        expectedContentVersion: draft.baseVersion,
        attemptKey: draft.attemptKey,
        sections: parsed.sections,
        userId: draft.userId,
      }).catch(() => null);
      if (!result?.success) {
        setError(failureSentence(result?.error ?? null, draft.edited));
        return;
      }
      saved(result.attempt, result.contentVersion);
      setAttempted(false);
      // A retry after a lost answer can name a version the page already shows or has passed.
      const confirmed = result.contentVersion <= offer.contentVersion || (await settle.confirmChange(since));
      if (confirmed) showBanner({ variant: 'success', message: 'Positionen gespeichert.' });
    });
  };

  return (
    <OfferContentForm
      sections={draft.sections}
      figures={figures}
      error={error}
      pending={pending}
      onSubmit={submit}
    >
      {newerElsewhere && (
        <ReloadNotice
          onReload={() => {
            reload();
            setError(null);
          }}
        >
          Jemand hat die Positionen inzwischen geändert. Lade sie neu, deine Eingaben gehen dabei verloren.
        </ReloadNotice>
      )}
      <OfferSectionList
        offerId={offer.id}
        sections={draft.sections}
        calculation={figures?.calculation ?? null}
        onChange={(next) => {
          edit(next);
          // A sentence about the earlier content no longer applies to the changed one.
          setError(null);
        }}
        onAddCatalog={addCatalog}
        onHold={hold}
        newKey={newKey}
        errors={errors}
        disabled={pending}
      />
      <ErrorText className="break-words">{notice}</ErrorText>
    </OfferContentForm>
  );
}

function OfferContentForm(props: {
  sections: SectionForm[];
  figures: ReturnType<typeof liveContentFigures>;
  error: string | null;
  pending: boolean;
  onSubmit: () => void;
  children: React.ReactNode;
}) {
  const { sections, figures, error, pending, onSubmit, children } = props;
  // The server shows the fields before React can include their edits in the save.
  const hydrated = useHydrated();
  const positions = (
    <div>
      <SectionTitle as="h3" id="offer-content-title" className="mb-3.5 text-foreground">
        Titel und Positionen
      </SectionTitle>
      <div className="space-y-4">{children}</div>
    </div>
  );
  const calculation = figures?.calculation ?? null;
  return (
    <div role="form" aria-labelledby="offer-content-title" style={AREA_COLUMN} inert={!hydrated}>
      <FormBody
        state={{
          kind: 'ready',
          sections: [
            { fields: positions },
            { fields: <InvoiceTotals amounts={figures?.amounts ?? null} /> },
            { fields: <OfferCalculationPanel sections={sections} calculation={calculation} /> },
          ],
          error,
          onSubmit,
          submit: { label: 'Speichern', icon: Save, pending },
        }}
      />
    </div>
  );
}

/** A newer version is on the page while own input waits: the sentence names what changed. */
function ReloadNotice({ children, onReload }: { children: React.ReactNode; onReload: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <TriangleAlert className="size-4 shrink-0 text-warning-text" />
      <p className="min-w-60 flex-1">{children}</p>
      <Button type="button" variant="outline" onClick={onReload}>
        Neu laden
      </Button>
    </div>
  );
}

/** The Titel in order, or the first step while there is none, and adding a Titel. */
function OfferSectionList({
  offerId,
  sections,
  calculation,
  onChange,
  onAddCatalog,
  onHold,
  newKey,
  errors,
  disabled,
}: {
  offerId: string;
  sections: SectionForm[];
  calculation: OfferCalculation | null;
  onChange: (sections: SetStateAction<SectionForm[]>) => void;
  onAddCatalog: (section: SectionForm, kind: OfferPickKind, positions: PositionForm[]) => void;
  /** Holds the text while a catalog pick reads its price; the answer calls the release. */
  onHold: (section: SectionForm, kind: OfferPickKind, name: string) => (failure?: string) => void;
  newKey: () => string;
  errors: Record<string, string | undefined>;
  disabled: boolean;
}) {
  const kiStart = useOfferKiStart();
  const empty = sections.length === 0;
  const addSection = (
    <Button
      type="button"
      variant="outline"
      {...(empty && { size: 'form-submit' })}
      onClick={() => onChange([...sections, { key: newKey(), title: '', positions: [] }])}
      disabled={disabled}
    >
      <Plus className="size-4" />
      Titel hinzufügen
    </Button>
  );
  return (
    <>
      {empty ? (
        <EmptyState
          size="compact"
          title="Noch keine Positionen."
          reason="Das Angebot ist noch leer."
          nextStep="Lege den ersten Titel an, zum Beispiel „Heizung“, und füge ihm Positionen hinzu."
        />
      ) : (
        <ol className="space-y-4">
          {sections.map((section, index) => (
            <OfferSectionFields
              key={section.key}
              offerId={offerId}
              index={index}
              count={sections.length}
              section={section}
              figures={calculation?.sections[index] ?? null}
              onChange={(next) => onChange(sections.map((current, at) => (at === index ? next : current)))}
              onMove={(direction) => onChange(move(sections, index, direction))}
              onRemove={() => onChange(sections.filter((_section, at) => at !== index))}
              onPickCatalog={(kind, name) => onHold(section, kind, name)}
              onAddCatalog={(kind, positions) => onAddCatalog(section, kind, positions)}
              newKey={newKey}
              errors={errors}
              disabled={disabled}
            />
          ))}
        </ol>
      )}
      {empty ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {addSection}
          {kiStart}
        </div>
      ) : (
        addSection
      )}
    </>
  );
}
