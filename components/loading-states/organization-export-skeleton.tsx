'use client';

import type { ReactElement } from 'react';

import {
  ExportFrame,
  ExportInstructions,
  ExportPartRow,
  ExportSummaryPlaceholder,
  HISTORY_GROUP,
  START_GROUP,
  START_SUBMIT,
} from '@/components/settings/organization-export/export-parts';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { StatusPill } from '@/components/ui/badge';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

/** The last export with its two parts, the fewest an export with documents has. */
const LAST_EXPORT = (
  <>
    <ExportSummaryPlaceholder />
    <ExportFrame
      rows={
        <>
          <ExportPartRow
            loading
            title="Teil 1: Daten und Dokumentenverzeichnis"
            status={
              <StatusPill domain="exportPart" state="ready">
                Bereit bis 31.12.2026
              </StatusPill>
            }
            action={
              <ButtonSkeleton variant="outline" size="sm">
                Herunterladen
              </ButtonSkeleton>
            }
          />
          <ExportPartRow
            loading
            title="Teil 2: 14 Dateien, 44,1 MB"
            status={
              <StatusPill domain="exportPart" state="pending">
                Ausstehend
              </StatusPill>
            }
          />
        </>
      }
    />
  </>
);

/** Einstellungen → Datenexport while it loads. */
export function OrganizationExportSkeleton(): ReactElement {
  const header = useSettingsHeader('datenexport');
  return (
    <FormGroupsLayout
      header={header}
      primary={START_GROUP.id}
      groups={[
        {
          ...START_GROUP,
          state: { kind: 'loading', sections: [{ fields: <ExportInstructions /> }], submit: START_SUBMIT },
        },
        { ...HISTORY_GROUP, state: { kind: 'loading', sections: [{ fields: LAST_EXPORT }] } },
      ]}
    />
  );
}
