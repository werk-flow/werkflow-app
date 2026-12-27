'use client';

import { useState } from 'react';

import {
  NoOwnResponsibility,
  OwnResponsibilitySummary,
} from '@/components/settings/own-responsibility-summary';
import {
  NoDelegations,
  PersonnelGroups,
  PersonnelRow,
  PersonnelRows,
  RULE_ACTIONS,
  RuleFrame,
  RulesLead,
} from '@/components/settings/personnel-settings-parts';
import { ConfigurationDialog } from '@/components/settings/responsibility-configuration-dialog';
import { lazyDelegationDialog } from '@/components/settings/responsibility-delegation-lazy-dialog';
import { DelegationList } from '@/components/settings/responsibility-delegation-list';
import { holderSourceLabel, personName } from '@/components/settings/responsibility-display';
import type { FormGroupProps } from '@/components/shared/form-body';
import { Button } from '@/components/ui/button';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { EffectiveResponsibilityHolder } from '@/lib/responsibilities/resolution';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';
import {
  orderByPersonName,
  ORGANIZATION_RESPONSIBILITIES,
  type OrganizationResponsibility,
  type ResponsibilityPerson,
} from '@/lib/responsibilities/types';

type ResponsibilityRead = { data: ResponsibilitySettingsData; stale: NonNullable<FormGroupProps['stale']> };

export type ResponsibilityDialogProps = ResponsibilityRead & {
  responsibility: OrganizationResponsibility;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function ResponsibilitySettings({ data, stale }: ResponsibilityRead) {
  useRealtimeRouterRefresh({
    tables: [
      'organization_responsibility_configurations',
      'organization_responsibility_assignments',
      'organization_responsibility_delegations',
      'organization_members',
      'employee_records',
    ],
  });

  const isCurrentUserAffected =
    data.currentEmployeeRecordId !== null &&
    (ORGANIZATION_RESPONSIBILITIES.some((responsibility) =>
      data.effective[responsibility].holders.some(
        (holder) => holder.employeeRecordId === data.currentEmployeeRecordId,
      ),
    ) ||
      data.delegations.some(
        (delegation) =>
          delegation.delegatorEmployeeRecordId === data.currentEmployeeRecordId ||
          delegation.substituteEmployeeRecordId === data.currentEmployeeRecordId,
      ));

  if (data.currentUserRole === 'employee')
    return isCurrentUserAffected ? <OwnResponsibilitySummary data={data} /> : <NoOwnResponsibility />;

  return (
    <PersonnelGroups
      groups={[
        ...(isCurrentUserAffected ? [{ id: 'own', content: <OwnResponsibilitySummary data={data} /> }] : []),
        { id: 'lead', content: <RulesLead /> },
        ...ORGANIZATION_RESPONSIBILITIES.map((responsibility) => ({
          id: responsibility,
          testId: `responsibility-${responsibility}`,
          content: <ResponsibilityRule data={data} stale={stale} responsibility={responsibility} />,
        })),
      ]}
    />
  );
}

function CurrentHolders({
  people,
  holders,
}: {
  people: ResponsibilityPerson[];
  holders: EffectiveResponsibilityHolder[];
}) {
  if (holders.length === 0)
    return (
      <p className="text-action text-warning-text">
        Aktuell ist keine aktive Person verfügbar. Bitte prüfe die Verantwortlichkeit.
      </p>
    );
  return (
    <PersonnelRows>
      {orderByPersonName(holders, people).map((holder) => (
        <PersonnelRow
          key={holder.employeeRecordId}
          title={personName(people, holder.employeeRecordId)}
          lines={[holderSourceLabel(holder)]}
        />
      ))}
    </PersonnelRows>
  );
}

function ResponsibilityRule({
  data,
  stale,
  responsibility,
}: ResponsibilityRead & {
  responsibility: OrganizationResponsibility;
}) {
  const effective = data.effective[responsibility];
  const delegations = data.delegations
    .filter((delegation) => delegation.responsibility === responsibility)
    .toSorted((left, right) => right.validFrom.localeCompare(left.validFrom));
  const canEdit = data.isOwner;
  const [configurationOpen, setConfigurationOpen] = useState<boolean>();
  const [delegationOpen, setDelegationOpen] = useState(false);
  // The button waits while the delegation dialog downloads.
  const delegationWaiting = lazyDelegationDialog.useWaiting(delegationOpen);

  return (
    <>
      <RuleFrame
        responsibility={responsibility}
        mode={effective.mode === 'role_default' ? 'Standardrollen' : 'Bestimmte Personen'}
        canEdit={canEdit}
        actions={
          canEdit && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={delegationWaiting}
                onPointerEnter={lazyDelegationDialog.preload}
                onFocus={lazyDelegationDialog.preload}
                onClick={() => setDelegationOpen(true)}
              >
                {RULE_ACTIONS.delegate}
              </Button>
              <Button type="button" variant="outline" onClick={() => setConfigurationOpen(true)}>
                {RULE_ACTIONS.change}
              </Button>
            </>
          )
        }
        holders={<CurrentHolders people={data.people} holders={effective.holders} />}
        delegations={
          delegations.length === 0 ? (
            <NoDelegations canEdit={canEdit} />
          ) : (
            <DelegationList data={data} delegations={delegations} canEdit={canEdit} />
          )
        }
      />
      {configurationOpen === undefined ? null : (
        <ConfigurationDialog
          stale={stale}
          data={data}
          responsibility={responsibility}
          open={configurationOpen}
          onOpenChange={setConfigurationOpen}
        />
      )}
      <lazyDelegationDialog.Dialog
        stale={stale}
        data={data}
        responsibility={responsibility}
        open={delegationOpen}
        onOpenChange={setDelegationOpen}
      />
    </>
  );
}
