'use client';

import { createContext, type ReactNode, use } from 'react';

import { type RetryStale, useStaleRecordGuard } from '@/components/dokumente/stale-record-guard';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';

const KeptRecordContext = createContext<ReturnType<typeof useGroupRead>['stale'] | undefined>(undefined);

/** Whether the page still shows an earlier read of its record, and the retry. */
export function useKeptRecord() {
  return use(KeptRecordContext);
}

/**
 * An open dialog covers the page's own notice. While the page's last read failed, or the dialog's `own`,
 * its write waits, the retry stands in the dialog and the typed values stay.
 */
export function useKeptRecordGuard(onWrite: () => void, own?: RetryStale) {
  const page = useKeptRecord();
  const retry = page?.stale ? page.onRetry : own;
  return useStaleRecordGuard(retry, onWrite, 'Deine Eingaben bleiben erhalten.');
}

/** The retry for an open confirmation while the page's last read failed, else null. Its step waits for it. */
export function useKeptRecordHold() {
  const page = useKeptRecord();
  return useStaleRecordGuard(
    page?.stale ? page.onRetry : undefined,
    () => undefined,
    'Du kannst fortfahren, sobald die aktuellen Angaben geladen sind.',
  ).feedback;
}

/**
 * One record's page through a refresh that fails: it keeps the record, the typed changes and the open dialog.
 * A form frame's `stale` and a record page's `region` say that the data may be out of date and offer the retry. Only
 * a first read without a record shows its failure.
 */
export function KeptRecord({
  recordId,
  failed,
  children,
}: {
  recordId: string;
  /** The read of this render failed, so `children` is its failure. */
  failed: boolean;
  children: ReactNode;
}) {
  const { shown, stale } = useGroupRead(failed ? null : children, recordId);
  if (!shown) return children;
  return <KeptRecordContext value={stale}>{shown}</KeptRecordContext>;
}

/**
 * The `region` of a record page: inert below the notice while its last read failed. `tools` holds the
 * header's own steps, whose notice stands below them.
 */
export function KeptRecordRegion({ tools = false, children }: { tools?: boolean; children: ReactNode }) {
  const kept = useKeptRecord();
  if (!kept) return children;
  const region = (
    <StaleRegion
      // An open menu renders outside the inert part. A new key closes it when a refresh fails.
      key={tools && kept.stale ? 'stale' : 'current'}
      {...kept}
      {...(tools && { notice: null, className: 'flex items-center gap-2' })}
    >
      {children}
    </StaleRegion>
  );
  if (tools) return region;
  // On a phone the path's bar ends in a line, so the notice keeps its distance from it. The loading page has
  // no such block: the slot tells the skeleton check to compare what stands in it.
  return (
    <div data-slot="kept-record" className={kept.stale ? 'pt-3 md:pt-0' : undefined}>
      {region}
    </div>
  );
}
