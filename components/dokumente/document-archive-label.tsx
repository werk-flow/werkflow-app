'use client';

import { Lock } from 'lucide-react';

import type { DocumentArchive, DocumentOrigin } from '@/lib/documents/types';
import { getArchiveLabel, getOriginLabel } from './document-library-file-labels';

// Both lines take their size and color from the row's second line. They wrap: a cut date or an old
// number that ends in „…“ would say nothing.

/** A library row's archive line: the filed state and the retention end, when there is one. */
export function DocumentArchiveLabel({ archive }: { archive: DocumentArchive | null }) {
  const label = getArchiveLabel(archive);
  if (!label) return null;
  return (
    <p className="flex items-start gap-1">
      {archive?.filedAt ? <Lock className="mt-0.5 size-3 shrink-0" aria-hidden="true" /> : null}
      <span>{label}</span>
    </p>
  );
}

/** A library row's origin line: the old system and number a search also matches. */
export function DocumentOriginLabel({ origin }: { origin: DocumentOrigin }) {
  const label = getOriginLabel(origin);
  if (!label) return null;
  return <p className="wrap-anywhere">{label}</p>;
}
