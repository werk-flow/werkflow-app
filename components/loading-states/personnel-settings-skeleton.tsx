'use client';

import type { ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import {
  EmptyPlaceholder,
  NO_OWN,
  NoDelegations,
  noTemplates,
  OWN_GROUP,
  PersonnelGroups,
  PersonnelPage,
  PersonnelRow,
  PersonnelRows,
  RuleActionsPlaceholder,
  RuleFrame,
  RulesLead,
  TEMPLATES_GROUP,
} from '@/components/settings/personnel-settings-parts';
import { OwnResponsibilitySummary } from '@/components/settings/own-responsibility-summary';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import { Section } from '@/components/shared/section';
import { canAdminister } from '@/lib/org/can-administer';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { ORGANIZATION_RESPONSIBILITIES, type OrganizationResponsibility } from '@/lib/responsibilities/types';

/** Most employees answer for nothing. */
const OWN_EMPTY = (
  <Section
    title={OWN_GROUP.title}
    state={{
      kind: 'ready',
      content: <EmptyPlaceholder empty={NO_OWN} />,
    }}
  />
);
const HOLDERS = (
  <PersonnelRows>
    {[0, 1].map((index) => (
      <PersonnelRow key={index} loading title="" lines={['Standard: Admin']} />
    ))}
  </PersonnelRows>
);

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
      delegations={<NoDelegations canEdit={canEdit} loading />}
    />
  );
}

/** One group, as on the page, where one read stands behind them all. */
function ResponsibilitiesPlaceholder({ canEdit }: { canEdit: boolean }) {
  return (
    <div>
      <PersonnelGroups
        groups={[
          { id: 'own', content: <OwnResponsibilitySummary /> },
          { id: 'lead', content: <RulesLead /> },
          ...ORGANIZATION_RESPONSIBILITIES.map((responsibility) => ({
            id: responsibility,
            content: <RulePlaceholder responsibility={responsibility} canEdit={canEdit} />,
          })),
        ]}
      />
    </div>
  );
}

/** Einstellungen → Mitarbeiter while it loads. */
export function PersonnelSettingsSkeleton(): ReactElement {
  const { activeOrg } = useOrganization();
  const { title, nav } = useSettingsHeader('mitarbeiter');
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
                    state={{ kind: 'ready', content: <EmptyPlaceholder empty={noTemplates(canEdit)} /> }}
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
