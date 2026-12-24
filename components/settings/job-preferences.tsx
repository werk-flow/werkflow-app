'use client';

import { FormGroupsLayout } from '@/components/shared/form-layout';
import type { FormGroupProps, Header } from '@/components/shared/form-body';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import { useColumnsGroup } from './auftraege-column-settings-form';
import { COLUMNS_GROUP } from './jobs-projects-parts';
import { useLookaheadGroup } from './maintenance-lookahead-card';
import { AreaPicker } from './area-picker';
import { useSettingsHeader } from './use-settings-header';

type Lookahead = { days: number | null };

/** Einstellungen → Aufträge & Projekte: the person's own columns, then for admins the company's lead time. */
export function JobPreferences({
  organizationId,
  organizationName,
  columns,
  lookahead,
}: {
  organizationId: string;
  organizationName: string;
  /** Null when the read failed. */
  columns: AuftraegeColumnId[] | null;
  /** Read for admins only. */
  lookahead: Lookahead | null;
}) {
  const header = useSettingsHeader('auftraege-projekte', AreaPicker);
  const columnsGroup = useColumnsGroup(columns, organizationName);
  return lookahead ? (
    <WithLookahead
      header={header}
      columnsGroup={columnsGroup}
      organizationId={organizationId}
      lookahead={lookahead}
    />
  ) : (
    <FormGroupsLayout header={header} primary={COLUMNS_GROUP.id} groups={[columnsGroup]} />
  );
}

function WithLookahead({
  header,
  columnsGroup,
  organizationId,
  lookahead,
}: {
  header: Header;
  columnsGroup: FormGroupProps<typeof COLUMNS_GROUP.id>;
  organizationId: string;
  lookahead: Lookahead;
}) {
  const lookaheadGroup = useLookaheadGroup(organizationId, lookahead.days);
  return (
    <FormGroupsLayout header={header} primary={COLUMNS_GROUP.id} groups={[columnsGroup, lookaheadGroup]} />
  );
}
