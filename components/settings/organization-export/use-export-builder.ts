'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { useBusyIds } from '@/hooks/use-busy-id';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { buildOrganizationExportPart, startOrganizationExport } from '@/lib/org-export/actions';
import { ORGANIZATION_EXPORT_MESSAGES } from '@/lib/org-export/messages';

const START_FAILED = 'Der Export konnte nicht gestartet werden. Versuche es in einem Moment erneut.';

function withRefusal(
  current: ReadonlyMap<string, string>,
  partId: string,
  code: string | null,
): ReadonlyMap<string, string> {
  const next = new Map(current);
  if (code === null) next.delete(partId);
  else next.set(partId, code);
  return next;
}

/**
 * Starts an export and builds its parts one request each, in order. A part
 * that fails keeps its refusal code and builds again alone; the others go on.
 * The route reads again after each part, so the page shows its state. A
 * failure stands on its part's row, so only a finished export has a banner.
 */
export function useExportBuilder() {
  const router = useRouter();
  const { showBanner } = useBanner();
  const flow = usePendingTask();
  const building = useBusyIds();
  const [startRefusal, setStartRefusal] = useState<string | null>(null);
  const [partRefusals, setPartRefusals] = useState<ReadonlyMap<string, string>>(new Map());
  /** The parts that the last run could not build. */
  const [failedPartIds, setFailedPartIds] = useState<readonly string[]>([]);

  const buildParts = async (partIds: readonly string[]): Promise<void> => {
    const failures: string[] = [];
    setFailedPartIds([]);
    for (const partId of partIds) {
      setPartRefusals((current) => withRefusal(current, partId, null));
      const result = await building
        .run(partId, () => buildOrganizationExportPart(partId))
        .catch(() => ({ success: false, error: 'export_part_failed' }) as const);
      if (!result.success) {
        failures.push(partId);
        setPartRefusals((current) => withRefusal(current, partId, result.error));
      }
      router.refresh();
    }
    setFailedPartIds(failures);
    if (failures.length === 0)
      showBanner({ variant: 'success', message: 'Der Export ist fertig. Lade jetzt jeden Teil herunter.' });
  };

  const start = () => {
    setStartRefusal(null);
    void flow.run(async () => {
      const started = await startOrganizationExport().catch(
        () => ({ success: false, error: 'export_start_failed' }) as const,
      );
      if (!started.success) {
        setStartRefusal(describeFailure(started.error, ORGANIZATION_EXPORT_MESSAGES, START_FAILED));
        return;
      }
      router.refresh();
      await buildParts(started.partIds);
    });
  };

  const build = (partIds: readonly string[]) => {
    void flow.run(() => buildParts(partIds));
  };

  return {
    start,
    build,
    isRunning: flow.isPending,
    isBuilding: building.isBusy,
    startRefusal,
    partRefusals,
    failedPartIds,
  };
}
