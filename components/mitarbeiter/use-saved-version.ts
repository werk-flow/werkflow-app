import { useState } from 'react';

/**
 * The versions the list shows: one saved here holds its saved values until the refreshed list
 * arrives. A form opened before that starts from them, so its save is not refused as outdated.
 */
export function useSavedVersion<Version extends { id: string }>(
  versions: Version[],
): [shown: Version[], keepSaved: (saved: Version) => void] {
  const [kept, setKept] = useState({ shown: versions, over: versions });
  const shown = kept.over === versions ? kept.shown : versions;
  const keepSaved = (saved: Version) =>
    setKept({ shown: shown.map((version) => (version.id === saved.id ? saved : version)), over: versions });
  return [shown, keepSaved];
}
