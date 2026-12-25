'use client';

import { useState } from 'react';

import { useServerAction } from '@/hooks/use-server-action';
import type { CustomerActions } from '@/lib/photo-cases/customer-client';
import type { CustomerDraft } from '@/lib/photo-cases/customer-draft';
import type { CustomerEntry, PhotoTopic } from '@/lib/photo-cases/customer-form';
import { describeSendFailure } from '@/lib/photo-cases/customer-messages';
import { PHOTO_MOTIFS } from '@/lib/photo-cases/customer-motifs';
import type { CustomerPhoto, PhotoWishes } from '@/lib/photo-cases/photo-wishes';
import { ContactStep, type Contact } from './contact-step';

/**
 * The last step. A press gives each photo that is not settled its line, and the lines stay until the next press: what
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
  const [error, setError] = useState<string | null>(null);
  /** The slots with a line. */
  const [lines, setLines] = useState<readonly string[]>([]);
  /** The photos the customer was told are missing. */
  const [named, setNamed] = useState<readonly string[]>([]);
  const [sending, setSending] = useState(false);
  const name = (missing: readonly CustomerPhoto[]) =>
    setNamed((ids) => [...ids, ...missing.map(({ id }) => id)]);
  const { run, isPending } = useServerAction(async (entry: CustomerEntry, left: readonly string[]) => {
    const failure = await photos.settle(topic);
    if (failure) return { success: false as const, error: failure };
    // The one rule: every photo of the topic is stored, or was named to the customer as missing before this press.
    const missing = photos.missingOf(topic);
    if (missing.some(({ id }) => !left.includes(id))) {
      name(missing);
      return null;
    }
    return send(token, entry);
  });
  const press = async (contact: Contact | null, anyway: boolean) => {
    const lost = photos.missingOf(topic).filter(({ state }) => state === 'failed');
    // A line that turned red since the last press has named its photo too.
    const shown = lost.filter(({ slot }) => lines.includes(slot)).map(({ id }) => id);
    const left = anyway ? [...named, ...shown] : [];
    const ready = lost.every(({ id }) => left.includes(id)) ? contact : null;
    const open = PHOTO_MOTIFS[topic].filter(
      ({ slot }) => !['stored', 'none'].includes(photos.progressOf({ topic, slot })),
    );
    setLines(open.map(({ slot }) => slot));
    name(lost);
    setError(null);
    setSending(ready !== null);
    if (!ready) return;
    const answer = await run({ topic, answers: draft.answers, text: draft.text.trim(), ...ready }, left);
    if (answer?.success) onSent({ repeated: answer.repeated });
    else if (answer) setError(describeSendFailure(answer.error));
  };
  return (
    <ContactStep
      draft={draft}
      lines={PHOTO_MOTIFS[topic].flatMap(({ slot, title }, index) =>
        lines.includes(slot)
          ? [{ title, progress: photos.progressOf({ topic, slot }), onShow: () => onShowPhoto(index) }]
          : [],
      )}
      sending={sending}
      isPending={isPending}
      error={error}
      onChange={onChange}
      onPress={press}
      onBack={onBack}
    />
  );
}
