'use client';

import { useId, useState, type ReactElement } from 'react';

import { DeliveryEntries } from '@/components/delivery/delivery-entry-list';
import { SectionTitle } from '@/components/shared/section-title';
import type { DeliveryEntry, DeliveryList } from '@/lib/delivery/delivery-types';
import { focusOnMount } from '@/lib/ui/focus-on-mount';

/**
 * The attempts an open send names as shown. A page that reads again behind the dialog does not change them: the
 * server refuses the press, the dialog lists what was added since it opened, and only the press after that names
 * the new number.
 */
export function useShownDeliveries(list: DeliveryList, refresh: () => Promise<void>) {
  const [opened] = useState(list);
  const [shown, setShown] = useState(list);
  const [refused, setRefused] = useState(false);
  if (refused && list.attempts !== shown.attempts) {
    setShown(list);
    setRefused(false);
  }
  const before = new Map(opened.entries.map((entry) => [entry.id, entry.attempts]));
  const addedIds = new Set(
    shown.entries.filter((entry) => entry.attempts !== before.get(entry.id)).map((entry) => entry.id),
  );
  return {
    attempts: shown.attempts,
    /** The next press sends or records beside deliveries added since the dialog opened. */
    changed: shown.attempts !== opened.attempts,
    added: list.entries.filter((entry) => addedIds.has(entry.id)),
    /** The server answered `deliveries_changed`: reads the deliveries and shows the added ones. */
    onRefused: async () => {
      await refresh();
      setRefused(true);
    },
  };
}

/** The deliveries added since the dialog opened. They take the focus, so a held Enter does not confirm them. */
export function AddedDeliveries({ entries }: { entries: readonly DeliveryEntry[] }): ReactElement {
  const titleId = useId();
  return (
    <section ref={focusOnMount} tabIndex={-1} aria-labelledby={titleId} className="outline-none">
      <SectionTitle id={titleId}>Änderungen beim Versand</SectionTitle>
      <DeliveryEntries entries={entries} host={null} />
    </section>
  );
}
