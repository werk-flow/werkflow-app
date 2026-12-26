'use client';

import { useState } from 'react';

import { useServerAction } from '@/hooks/use-server-action';
import type { CustomerActions } from '@/lib/photo-cases/customer-client';
import type { CustomerDraft } from '@/lib/photo-cases/customer-draft';
import type { CustomerEntry, PhotoTopic } from '@/lib/photo-cases/customer-form';
import { describePhotoFlaw, describeSendFailure } from '@/lib/photo-cases/customer-messages';
import { PHOTO_MOTIFS } from '@/lib/photo-cases/customer-motifs';
import { READ_MS, type CustomerPhoto, type PhotoWishes } from '@/lib/photo-cases/photo-wishes';
import { ContactStep, type Contact, type PhotoLine, type PhotoRequest } from './contact-step';

const KEEP_OPEN = 'Bitte lassen Sie die Seite offen.';
const NOTHING_SENT = 'Es wurde noch nichts gesendet.';

/** Whether the customer could read that the photo is missing: its line stood there, and red, for a second. */
const wasRead = (
  { state, failedAt = 0 }: CustomerPhoto,
  lineSince: number | undefined,
  now: number,
): boolean => state === 'failed' && lineSince !== undefined && now - Math.max(lineSince, failedAt) >= READ_MS;

/** What becomes of the entry as things stand; '' when only the place is kept. */
function noticeOf(
  lines: readonly PhotoLine[],
  { isPending, sent, isHeldBack }: { isPending: boolean; sent: boolean; isHeldBack: boolean },
): string {
  const running = lines.some(({ progress }) => progress === 'uploading' || progress === 'removing');
  if (!sent || isHeldBack) return isPending && running ? `${NOTHING_SENT} ${KEEP_OPEN}` : NOTHING_SENT;
  if (!isPending) return '';
  return `${lines.length > 0 ? 'Danach wird alles abgesendet.' : 'Ihre Angaben werden gesendet.'} ${KEEP_OPEN}`;
}

/** The photos of the topic a better one is asked for. */
const requestsOf = (
  topic: PhotoTopic,
  photos: PhotoWishes,
  onShowPhoto: (index: number) => void,
): PhotoRequest[] =>
  PHOTO_MOTIFS[topic].flatMap((motif, index) => {
    const flaw = photos.openRequestOf({ topic, slot: motif.slot });
    return flaw
      ? [{ title: motif.title, text: describePhotoFlaw(motif, flaw), onShow: () => onShowPhoto(index) }]
      : [];
  });

/**
 * The last step. A press gives each photo that is not settled its line, and the lines stay until a press sends: what
 * happens meanwhile changes their words, never the place of a button.
 */
export function SendStep({
  token,
  topic,
  draft,
  photos,
  send,
  onChange,
  onShowPhoto,
  onBack,
  onSent,
}: {
  token: string;
  topic: PhotoTopic;
  draft: CustomerDraft;
  photos: PhotoWishes;
  send: CustomerActions['send'];
  onChange: (changes: Partial<CustomerDraft>) => void;
  onShowPhoto: (index: number) => void;
  onBack: () => void;
  onSent: (sent: { repeated: boolean }) => void;
}) {
  /** As things stood when the step opened: a later answer would move the fields. */
  const [requests] = useState(() => requestsOf(topic, photos, onShowPhoto));
  const [error, setError] = useState<string | null>(null);
  /** The slots with a line, each with the moment it appeared, on the clock of `performance.now()`. */
  const [lines, setLines] = useState<ReadonlyMap<string, number>>(new Map());
  /** Once given, the place of the notice stays: without it the buttons would move up between two taps. */
  const [hasPlace, setHasPlace] = useState(false);
  /** The last press: whether it sent or held everything back, and which photos it left behind. */
  const [last, setLast] = useState<{ sent: boolean; left: readonly string[] } | null>(null);
  const { run, isPending } = useServerAction(async (entry: CustomerEntry, left: readonly string[]) => {
    const failure = await photos.settle(topic);
    if (failure) return { success: false as const, error: failure };
    // The one rule: every photo of the topic is stored, or the customer had read before this press that it is missing.
    if (photos.missingOf(topic).some(({ id }) => !left.includes(id))) return null;
    return send(token, entry);
  });
  const press = async (contact: Contact | null, anyway: boolean) => {
    const now = performance.now();
    const read = photos.missingOf(topic).filter((photo) => wasRead(photo, lines.get(photo.slot), now));
    const left = anyway ? read.map(({ id }) => id) : [];
    const unread = photos.missingOf(topic).some(({ id, state }) => state === 'failed' && !left.includes(id));
    const ready = unread ? null : contact;
    const open = PHOTO_MOTIFS[topic]
      .map(({ slot }) => slot)
      .filter((slot) => !['stored', 'none'].includes(photos.progressOf({ topic, slot })));
    // A press that sends nothing takes no line away: the next tap would land on another button.
    const kept = ready ? open : [...lines.keys(), ...open];
    setLines(new Map(kept.map((slot) => [slot, lines.get(slot) ?? now])));
    setHasPlace(hasPlace || ready !== null || kept.length > 0);
    setLast({ sent: ready !== null, left });
    setError(null);
    if (!ready) return;
    const answer = await run({ topic, answers: draft.answers, text: draft.text.trim(), ...ready }, left);
    if (answer?.success) onSent({ repeated: answer.repeated });
    else if (answer) setError(describeSendFailure(answer.error));
    else setLast({ sent: false, left });
  };
  const shown = PHOTO_MOTIFS[topic].flatMap(({ slot, title }, index) =>
    lines.has(slot)
      ? [{ title, progress: photos.progressOf({ topic, slot }), onShow: () => onShowPhoto(index) }]
      : [],
  );
  return (
    <ContactStep
      draft={draft}
      requests={requests}
      lines={shown}
      notice={
        hasPlace && last
          ? noticeOf(shown, { isPending, sent: last.sent, isHeldBack: photos.isHeldBack(topic, last.left) })
          : null
      }
      isPending={isPending}
      error={error}
      onChange={onChange}
      onPress={press}
      onBack={onBack}
    />
  );
}
