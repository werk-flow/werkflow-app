import { PageActionButton } from '@/components/shared/page-action';
import type { RegionState } from '@/components/shared/section';

/** Why a catalog shows no row, and the one next step: the first record, the active ones, or no filter. */
export function catalogEmpty({
  hasAny,
  first,
  unmatched,
  archive,
  archiveOnly,
  onReset,
}: {
  /** False while the organization has no record at all. */
  hasAny: boolean;
  first: { title: string; reason: string; action: string };
  unmatched: { title: string; reason: string };
  archive: { reason: string; resetLabel: string };
  /** The archive is open and nothing else narrows it. */
  archiveOnly: boolean;
  onReset: () => void;
}): RegionState {
  if (!hasAny)
    return {
      kind: 'empty',
      empty: {
        title: first.title,
        reason: first.reason,
        action: <PageActionButton variant="outline">{first.action}</PageActionButton>,
      },
    };
  return {
    kind: 'empty',
    empty: { title: unmatched.title, ...(archiveOnly ? archive : { reason: unmatched.reason }), onReset },
  };
}
