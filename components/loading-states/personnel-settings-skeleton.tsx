'use client';

import type { ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import {
  EmptyPlaceholder,
  NO_OWN,
  noDelegations,
  noTemplates,
  OWN_GROUP,
  OWN_NOTE,
  PersonnelGroups,
  PersonnelPage,
  PersonnelRow,
  PersonnelRows,
  RuleActionsPlaceholder,
  RuleFrame,
  RulesLead,
  TEMPLATES_GROUP,
} from '@/components/settings/personnel-settings-parts';
import { useSettingsHeader, type SettingsPicker } from '@/components/settings/use-settings-header';
import { Section } from '@/components/shared/section';
import { Badge } from '@/components/ui/badge';
import { canAdminister } from '@/lib/org/can-administer';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { ORGANIZATION_RESPONSIBILITIES, type OrganizationResponsibility } from '@/lib/responsibilities/types';

function RowPlaceholders({ rows, pill, line }: { rows: number; pill?: string; line: string }) {
  return (
    <PersonnelRows>
      {Array.from({ length: rows }, (_, index) => (
        <PersonnelRow
          key={index}
          loading
          title=""
          lines={[line]}
          status={pill ? <Badge variant="secondary">{pill}</Badge> : undefined}
        />
      ))}
    </PersonnelRows>
  );
}

const OWN = (
  <Section
    title={OWN_GROUP.title}
    note={OWN_NOTE}
    state={{
      kind: 'loading',
      skeleton: (
        <RowPlaceholders
          rows={ORGANIZATION_RESPONSIBILITIES.length}
          pill="Aktuell verantwortlich"
          line="Standard: Admin"
        />
      ),
    }}
  />
);
/** Most employees answer for nothing. */
const OWN_EMPTY = (
  <Section
    title={OWN_GROUP.title}
    state={{
      kind: 'loading',
      skeleton: <EmptyPlaceholder empty={NO_OWN} />,
    }}
  />
);
const HOLDERS = <RowPlaceholders rows={2} line="Standard: Admin" />;

function RulePlaceholder({
  responsibility,
  canEdit,
}: {
  responsibility: OrganizationResponsibility;
  canEdit: boolean;
}) {
  return (
    <RuleFrame
      loading
      responsibility={responsibility}
      mode="Standardrollen"
      canEdit={canEdit}
      actions={canEdit && <RuleActionsPlaceholder />}
      holders={HOLDERS}
      delegations={<EmptyPlaceholder empty={noDelegations(canEdit)} />}
    />
  );
}

/** One group, as on the page, where one read stands behind them all. */
function ResponsibilitiesPlaceholder({ canEdit }: { canEdit: boolean }) {
  return (
    <div>
      <PersonnelGroups
        groups={[
          { id: 'own', content: OWN },
          { id: 'lead', content: <RulesLead loading /> },
          ...ORGANIZATION_RESPONSIBILITIES.map((responsibility) => ({
            id: responsibility,
            content: <RulePlaceholder responsibility={responsibility} canEdit={canEdit} />,
          })),
        ]}
      />
    </div>
  );
}

/** Einstellungen → Mitarbeiter while it loads. The route's loading file passes the `picker`. */
export function PersonnelSettingsSkeleton({ picker }: { picker?: SettingsPicker }): ReactElement {
  const { activeOrg } = useOrganization();
  const { title, nav } = useSettingsHeader('mitarbeiter', picker);
  const canEdit = activeOrg !== null && canAdminister(activeOrg.role);
  const office = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  return (
    <PersonnelPage
      title={title}
      nav={nav}
      primary={canEdit ? { kind: 'loading' } : null}
      groups={
        office
          ? [
              {
                id: 'templates',
                // A new company has none, and WerkFlow creates none.
                content: (
                  <Section
                    title={TEMPLATES_GROUP.title}
                    note={TEMPLATES_GROUP.note}
                    state={{ kind: 'loading', skeleton: <EmptyPlaceholder empty={noTemplates(canEdit)} /> }}
                  />
                ),
              },
              { id: 'responsibilities', content: <ResponsibilitiesPlaceholder canEdit={canEdit} /> },
            ]
          : [{ id: 'own', content: OWN_EMPTY }]
      }
    />
  );
}
