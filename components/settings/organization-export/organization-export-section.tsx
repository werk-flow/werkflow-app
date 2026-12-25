'use client';

import { AreaPicker } from '@/components/settings/area-picker';
import { useGroupRead } from '@/components/settings/use-group-read';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import type { FormGroupProps, Header } from '@/components/shared/form-body';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import type { OrganizationExportView } from '@/lib/org-export/view';
import { ExportInstructions, HISTORY_GROUP, NO_EXPORTS, START_GROUP, START_SUBMIT } from './export-parts';
import { exportHeading, OrganizationExportParts } from './organization-export-card';
import { useExportBuilder } from './use-export-builder';

type OrganizationExportProps = {
  organizationId: string;
  /** Null when their read failed. */
  exports: OrganizationExportView[] | null;
};

/**
 * Einstellungen → Datenexport, for Admin: start an export, then build its parts one request each while the
 * page stays open, and download each part. Another organization starts the page anew.
 */
export function OrganizationExportSection({ organizationId, exports }: OrganizationExportProps) {
  const header = useSettingsHeader('datenexport', AreaPicker);
  return <OrganizationExports key={organizationId} header={header} exports={exports} />;
}

/** A failed part whose row is not on the page, such as after a failed refresh, says so at the start. */
function failureWithoutRow(
  failedPartIds: readonly string[],
  exports: readonly OrganizationExportView[],
): string | null {
  const shown = new Set(exports.flatMap(({ parts }) => parts.map((part) => part.id)));
  const missing = failedPartIds.filter((id) => !shown.has(id)).length;
  if (missing === 0) return null;
  return missing === 1
    ? 'Ein Teil konnte nicht erstellt werden.'
    : `${missing} Teile konnten nicht erstellt werden.`;
}

function OrganizationExports({
  header,
  exports,
}: Pick<OrganizationExportProps, 'exports'> & { header: Header }) {
  const builder = useExportBuilder(exports);
  // A failed refresh keeps the exports, and with them what a running export has built so far.
  const { shown, stale } = useGroupRead(exports);
  if (!shown)
    return (
      <FormGroupsLayout
        header={header}
        groups={[
          {
            ...START_GROUP,
            state: { kind: 'failed', message: 'Datenexporte konnten nicht geladen werden' },
          },
        ]}
      />
    );
  const start: FormGroupProps = {
    ...START_GROUP,
    state: {
      kind: 'ready',
      sections: [{ fields: <ExportInstructions /> }],
      submit: { ...START_SUBMIT, pending: builder.isRunning, pendingLabel: 'Export wird erstellt' },
      error: builder.startRefusal ?? failureWithoutRow(builder.failedPartIds, shown),
      onSubmit: builder.start,
    },
  };
  const history: FormGroupProps[] =
    shown.length === 0
      ? [{ ...HISTORY_GROUP, state: { kind: 'empty', empty: NO_EXPORTS } }]
      : shown.map((organizationExport) => ({
          id: `export-${organizationExport.id}`,
          ...exportHeading(organizationExport),
          state: {
            kind: 'read',
            content: (
              <OrganizationExportParts
                parts={organizationExport.parts}
                isBuilding={builder.isBuilding}
                buildDisabled={builder.isRunning}
                partRefusals={builder.partRefusals}
                onBuild={builder.build}
              />
            ),
          },
        }));
  return (
    <FormGroupsLayout header={header} primary={START_GROUP.id} groups={[start, ...history]} stale={stale} />
  );
}
