'use client';

import type { ReactElement } from 'react';
import { useSelectedLayoutSegment } from 'next/navigation';

/** Picks the loading page of the route below the layout. The server renders the pages, so no skeleton ships as script. */
export function LoadingBySegment({
  pages,
  fallback,
}: {
  pages: Readonly<Record<string, ReactElement>>;
  fallback: ReactElement;
}): ReactElement {
  return pages[useSelectedLayoutSegment() ?? ''] ?? fallback;
}
