'use client';

import { useRef } from 'react';

import { SectionError } from '@/components/ui/section-error';

export type RetryStale = (() => Promise<void>) | undefined;

/**
 * Keeps a document dialog open while the last read of its record failed: the write waits,
 * its press leads to the retry, and the choice stays. Once the read lands, the write runs as usual.
 */
export function useStaleRecordGuard(retryStale: RetryStale, onWrite: () => void, kept?: string) {
  const retryRef = useRef<HTMLButtonElement>(null);
  if (!retryStale) return { onWrite, feedback: null };
  return {
    onWrite: () => retryRef.current?.focus(),
    feedback: (
      <SectionError
        title="Die Angaben konnten nicht aktualisiert werden"
        onRetry={retryStale}
        retryRef={retryRef}
      >
        {kept}
      </SectionError>
    ),
  };
}
