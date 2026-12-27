import {
  NO_OWN,
  OWN_GROUP,
  OWN_NOTE,
  PersonnelRow,
  PersonnelRows,
} from '@/components/settings/personnel-settings-parts';
import {
  DELEGATION_LABELS,
  holderSourceLabel,
  personName,
} from '@/components/settings/responsibility-display';
import { Section } from '@/components/shared/section';
import { StatusPill } from '@/components/ui/badge';
import { delegationWindowState } from '@/lib/responsibilities/delegation-window';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';
import {
  ORGANIZATION_RESPONSIBILITIES,
  RESPONSIBILITY_LABELS,
  type OrganizationResponsibility,
} from '@/lib/responsibilities/types';
import { formatGermanDate } from '@/lib/utils';

const HELD = (
  <StatusPill domain="responsibility" state="held">
    Aktuell verantwortlich
  </StatusPill>
);

/** What one responsibility means for the signed-in person: their part in it and their substitutions. */
function OwnResponsibility({
  data,
  responsibility,
}: {
  data: ResponsibilitySettingsData | undefined;
  responsibility: OrganizationResponsibility;
}) {
  if (!data)
    return (
      <PersonnelRow
        loading
        title={RESPONSIBILITY_LABELS[responsibility]}
        status={HELD}
        lines={['Standard: Admin']}
      />
    );
  const ownRecordId = data.currentEmployeeRecordId;
  const holder = data.effective[responsibility].holders.find(
    (candidate) => candidate.employeeRecordId === ownRecordId,
  );
  const substitutions = data.delegations
    .filter(
      (delegation) =>
        delegation.responsibility === responsibility &&
        (delegation.delegatorEmployeeRecordId === ownRecordId ||
          delegation.substituteEmployeeRecordId === ownRecordId),
    )
    .map((delegation) => {
      const other =
        delegation.substituteEmployeeRecordId === ownRecordId
          ? `Vertretung für ${personName(data.people, delegation.delegatorEmployeeRecordId)}`
          : `Vertreten durch ${personName(data.people, delegation.substituteEmployeeRecordId)}`;
      const state = delegationWindowState(delegation, data.businessDate);
      // The dates are the agreed window, so one that ended or was removed early says so.
      const over = state === 'ended' || state === 'removed' ? ` · ${DELEGATION_LABELS[state]}` : '';
      return {
        id: delegation.id,
        text: `${other} vom ${formatGermanDate(delegation.validFrom)} bis ${formatGermanDate(delegation.validUntil)}${over}`,
      };
    });
  return (
    <PersonnelRow
      title={RESPONSIBILITY_LABELS[responsibility]}
      status={
        holder ? (
          HELD
        ) : (
          <StatusPill domain="responsibility" state="not_held">
            Nicht verantwortlich
          </StatusPill>
        )
      }
      lines={[...(holder ? [holderSourceLabel(holder)] : []), ...substitutions]}
    />
  );
}

export function OwnResponsibilitySummary({ data }: { data?: ResponsibilitySettingsData }) {
  return (
    <Section
      title={OWN_GROUP.title}
      note={OWN_NOTE}
      state={{
        kind: 'ready',
        content: (
          <PersonnelRows>
            {ORGANIZATION_RESPONSIBILITIES.map((responsibility) => (
              <OwnResponsibility key={responsibility} data={data} responsibility={responsibility} />
            ))}
          </PersonnelRows>
        ),
      }}
    />
  );
}

export function NoOwnResponsibility() {
  return (
    <Section
      title={OWN_GROUP.title}
      state={{
        kind: 'empty',
        empty: { ...NO_OWN, size: 'compact' },
      }}
    />
  );
}
