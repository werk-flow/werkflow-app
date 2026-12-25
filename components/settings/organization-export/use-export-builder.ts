'use client';

import { useEffect, useRef, useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { useBusyIds } from '@/hooks/use-busy-id';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { buildOrganizationExportPart, startOrganizationExport } from '@/lib/org-export/actions';
import { ORGANIZATION_EXPORT_MESSAGES } from '@/lib/org-export/messages';
import type { OrganizationExportView } from '@/lib/org-export/view';
import { createChangeSettlement } from '@/lib/ui/change-settlement';

const START_FAILED = 'Der Export konnte nicht gestartet werden. Versuche es in einem Moment erneut.';

/** Longer than a page takes to show an answer. A build never waits for one that does not come. */
const SHOW_WAIT_MS = 10_000;

/** The build's request failed, so no answer brings the page along. */
const NO_ANSWER = 'export_part_unanswered';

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
 * Waits until the page shows the exports that a write's answer brought along,
 * and among them the export `exportId` if one is given. The router shows a
 * write's answer together with everything queued behind it, so a build started
 * before that would hold the rows back until it is done itself. A failed read
 * and a page that is gone do not keep a build waiting.
 */
function useShownExports(exports: OrganizationExportView[] | null) {
  const [settlement] = useState(createChangeSettlement);
  /** Null after a failed read and once the page is gone. */
  const latest = useRef(exports);
  useEffect(() => {
    latest.current = exports;
    settlement.changed();
  }, [exports, settlement]);
  useEffect(
    () => () => {
      latest.current = null;
      settlement.cancel();
    },
    [settlement],
  );

  const shown = async (since: number, exportId?: string): Promise<void> => {
    let seen = since;
    // After a failed read the next one may fail as well, without a change to wait for.
    while (latest.current && (await settlement.wait(SHOW_WAIT_MS, seen)) === 'changed') {
      const current: OrganizationExportView[] | null = latest.current;
      if (!exportId || !current || current.some(({ id }) => id === exportId)) return;
      seen = settlement.mark();
    }
  };
  return { mark: settlement.mark, shown };
}

/**
 * Starts an export and builds its parts one request each, in order. A part
 * that fails keeps its refusal code and builds again alone; the others go on.
 * The page shows a new export before its first part is built, and each part's
 * state before the next one. A failure stands on its part's row, so only a
 * finished export has a banner.
 */
export function useExportBuilder(exports: OrganizationExportView[] | null) {
  const { mark, shown } = useShownExports(exports);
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
      // The row stays „Wird erstellt“ until the page shows what became of the part.
      await building.run(partId, async () => {
        const since = mark();
        const result = await buildOrganizationExportPart(partId).catch(
          () => ({ success: false, error: NO_ANSWER }) as const,
        );
        if (!result.success) {
          failures.push(partId);
          setPartRefusals((current) => withRefusal(current, partId, result.error));
          if (result.error === NO_ANSWER) return;
        }
        await shown(since);
      });
    }
    setFailedPartIds(failures);
    if (failures.length === 0)
      showBanner({ variant: 'success', message: 'Der Export ist fertig. Lade jetzt jeden Teil herunter.' });
  };

  const start = () => {
    setStartRefusal(null);
    void flow.run(async () => {
      const since = mark();
      const started = await startOrganizationExport().catch(
        () => ({ success: false, error: 'export_start_failed' }) as const,
      );
      if (!started.success) {
        setStartRefusal(describeFailure(started.error, ORGANIZATION_EXPORT_MESSAGES, START_FAILED));
        return;
      }
      await shown(since, started.exportId);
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
