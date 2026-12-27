'use client';

import { PersonnelRow, PersonnelRows } from '@/components/settings/personnel-settings-parts';
import {
  ERROR_MESSAGES,
  responsibilityErrorMessage,
  personName,
} from '@/components/settings/responsibility-display';
import { useBanner } from '@/components/ui/banner';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useBusyIds } from '@/hooks/use-busy-id';
import { endResponsibilityDelegation } from '@/lib/responsibilities/actions';
import { delegationWindowState, type DelegationWindowState } from '@/lib/responsibilities/delegation-window';
import type { ResponsibilityDelegation } from '@/lib/responsibilities/resolution';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';
import { formatGermanDate } from '@/lib/utils';

const DELEGATION_LABELS = {
  planned: 'Geplant',
  active: 'Zeitlich begrenzt',
  ended: 'Beendet',
  removed: 'Entfernt',
} as const satisfies Record<DelegationWindowState, string>;

/** A window that has not started is removed, so it never takes effect; a running one ends today. */
const PLANNED_ACTION = { label: 'Entfernen', pending: 'Wird entfernt…' };
const ACTIVE_ACTION = { label: 'Heute beenden', pending: 'Wird beendet…' };

export function DelegationList({
  data,
  delegations,
  canEdit,
}: {
  data: ResponsibilitySettingsData;
  delegations: ResponsibilityDelegation[];
  canEdit: boolean;
}) {
  const { showBanner } = useBanner();
  const ending = useBusyIds();

  const handleEnd = async (delegationId: string, state: DelegationWindowState) => {
    await ending.run(delegationId, async () => {
      try {
        const result = await endResponsibilityDelegation(delegationId);
        if (!result.success) {
          showBanner({
            message: responsibilityErrorMessage(result.error),
            variant: 'error',
          });
          return;
        }
        // The action's response renders the route with the ended delegation.
        showBanner({
          message: state === 'planned' ? 'Die Vertretung wurde entfernt.' : 'Die Vertretung wurde beendet.',
          variant: 'success',
        });
      } catch {
        showBanner({ message: ERROR_MESSAGES.save_failed, variant: 'error' });
      }
    });
  };

  return (
    <PersonnelRows>
      {delegations.map((delegation) => {
        const state = delegationWindowState(delegation, data.businessDate);
        const action = state === 'planned' ? PLANNED_ACTION : state === 'active' ? ACTIVE_ACTION : null;
        const delegator = personName(data.people, delegation.delegatorEmployeeRecordId);
        const from = formatGermanDate(delegation.validFrom);
        return (
          <PersonnelRow
            key={delegation.id}
            title={personName(data.people, delegation.substituteEmployeeRecordId)}
            status={
              <StatusPill domain="delegation" state={state}>
                {DELEGATION_LABELS[state]}
              </StatusPill>
            }
            lines={[`Für ${delegator} · ${from}–${formatGermanDate(delegation.validUntil)}`]}
            action={
              canEdit && action ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={ending.anyBusy}
                  onClick={() => void handleEnd(delegation.id, state)}
                >
                  {ending.isBusy(delegation.id) ? action.pending : action.label}
                </Button>
              ) : null
            }
          />
        );
      })}
    </PersonnelRows>
  );
}
