'use client';

import { Fragment, type ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import {
  emptyPlaceholder,
  NO_OWN,
  delegationsEmpty,
  noTemplates,
  OWN_GROUP,
  personnelGroups,
  PersonnelPage,
  personnelRuleRows,
  RULE_ACTIONS,
  ruleFrame,
  RULES_LEAD,
  TEMPLATES_GROUP,
} from '@/components/settings/personnel-settings-parts';
import { ownResponsibilitySummary } from '@/components/settings/own-responsibility-summary';
import { buttonSkeleton } from '@/components/ui/button-skeleton';
import { Section } from '@/components/shared/section';
import { canAdminister } from '@/lib/org/can-administer';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { ORGANIZATION_RESPONSIBILITIES } from '@/lib/responsibilities/types';

/** Most employees answer for nothing. */
const OWN_EMPTY = (
  <Section
    title={OWN_GROUP.title}
    state={{
      kind: 'ready',
      content: emptyPlaceholder(NO_OWN),
    }}
  />
);
const HOLDERS = personnelRuleRows(
  ['admin', 'buero'].map((id) => ({ id, title: '', lines: ['Standard: Admin'] })),
  true,
);

const RULE_ACTIONS_PLACEHOLDER = (
  <>
    {Object.values(RULE_ACTIONS).map((label) => (
      <Fragment key={label}>
        {buttonSkeleton({ variant: 'outline', className: 'max-md:w-full', children: label })}
      </Fragment>
    ))}
  </>
);

function responsibilitiesPlaceholder(canEdit: boolean) {
  return (
    <div>
      {personnelGroups([
        { id: 'own', content: ownResponsibilitySummary() },
        { id: 'lead', content: RULES_LEAD },
        ...ORGANIZATION_RESPONSIBILITIES.map((responsibility) => ({
          id: responsibility,
          content: ruleFrame({
            responsibility,
            mode: 'Standardrollen',
            canEdit,
            loading: true,
            actions: canEdit && RULE_ACTIONS_PLACEHOLDER,
            holders: HOLDERS,
            delegations: delegationsEmpty(canEdit, true),
          }),
        })),
      ])}
    </div>
  );
}

/** Einstellungen → Mitarbeiter while it loads. */
export function PersonnelSettingsSkeleton(): ReactElement {
  const { activeOrg } = useOrganization();
  const canEdit = activeOrg !== null && canAdminister(activeOrg.role);
  const office = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  return (
    <PersonnelPage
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
                    state={{ kind: 'ready', content: emptyPlaceholder(noTemplates(canEdit)) }}
                  />
                ),
              },
              { id: 'responsibilities', content: responsibilitiesPlaceholder(canEdit) },
            ]
          : [{ id: 'own', content: OWN_EMPTY }]
      }
    />
  );
}
