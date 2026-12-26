import { useMemo, useState } from 'react';

import type { OrgMemberOption } from '../shared/employee-multi-select';
import { resolveVisibleAuftraegeColumns, type AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import { sameItems, sameRecords } from '@/lib/ui/memo-equality';
import { buildMemberLookup } from './unified-auftraege-display';

/** The people and the columns every row shows, unchanged while a route render rebuilds equal ones. */
export function useAuftraegeRowSettings({
  members,
  visibleColumns,
  hideClientColumn = false,
}: {
  members: OrgMemberOption[];
  visibleColumns: AuftraegeColumnId[];
  hideClientColumn?: boolean | undefined;
}) {
  const [shownMembers, setShownMembers] = useState(members);
  if (shownMembers !== members && !sameRecords(shownMembers, members)) setShownMembers(members);
  const [shownColumns, setShownColumns] = useState(visibleColumns);
  if (!sameItems(shownColumns, visibleColumns)) setShownColumns(visibleColumns);
  return {
    shownMembers,
    memberLookup: useMemo(() => buildMemberLookup(shownMembers), [shownMembers]),
    effectiveVisibleColumns: useMemo(
      () => resolveVisibleAuftraegeColumns(shownColumns, { hideClientColumn }),
      [hideClientColumn, shownColumns],
    ),
  };
}
