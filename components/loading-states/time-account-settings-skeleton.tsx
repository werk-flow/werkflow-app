'use client';
import { useOrganization } from '@/components/organization/organization-context';
import {
  AreaActionRow,
  AreaVersionList,
  AreaFieldSkeleton,
  AreaChoiceSkeleton,
  AreaLoadingGroup,
  AreaForm,
  AreaFieldRow,
} from '@/components/shared/area-form';
import { FormPair } from '@/components/shared/form-pair';
import {
  SETTINGS_DESCRIPTION,
  POLICY_DESCRIPTION,
  ASSIGNMENT_DESCRIPTION,
  POLICY_NAME,
  POLICY_DATE,
  accountDescription,
  mappingDescription,
} from '@/components/zeiterfassung/time-account-settings-copy';
import { canAdminister } from '@/lib/org/can-administer';
import { startDateHint } from '@/lib/time-accounts/opening-dates';
import { PAYROLL_CODE_ROWS } from '@/lib/time-accounts/payroll-mapping';

function RuleFields() {
  return (
    <>
      <AreaVersionList loading />
      <AreaVersionList loading />
      <FormPair>
        <AreaFieldSkeleton label={POLICY_NAME} />
        <AreaFieldSkeleton label={POLICY_DATE} hint={startDateHint('2000-01-01')} />
      </FormPair>
      <AreaChoiceSkeleton labels={['Standardversion bestätigen', 'Neue Ausnahmeregel anlegen']} />
    </>
  );
}

/** Reserve a default and an exception with one version each, one person and an open account. */
export function TimeAccountSettingsPlaceholder({ admin }: { admin: boolean }) {
  // Both buttons are drawn: on a narrow phone the second one wraps onto its own line.
  const account = (
    <AreaActionRow
      loading
      stacked="center"
      action="Zeitkonto korrigieren"
      quietAction={admin ? 'Datum korrigieren' : undefined}
    />
  );
  return (
    <AreaForm description={SETTINGS_DESCRIPTION}>
      {admin && (
        <>
          <AreaLoadingGroup title="Arbeitszeitregel" description={POLICY_DESCRIPTION}>
            <RuleFields />
          </AreaLoadingGroup>
          <AreaLoadingGroup title="Individuelle Regeln" description={ASSIGNMENT_DESCRIPTION}>
            <AreaActionRow loading action="Regel ändern" />
          </AreaLoadingGroup>
        </>
      )}
      <AreaLoadingGroup title="Zeitkonten" placeholder={admin ? accountDescription(1, 1) : ''} summary>
        {account}
      </AreaLoadingGroup>
      {admin && (
        <AreaLoadingGroup
          title="Lohnarten-Zuordnung"
          placeholder={mappingDescription(null)}
          submit="Zuordnung bestätigen"
        >
          <div className="divide-y">
            {PAYROLL_CODE_ROWS.map(({ key, label }) => (
              <AreaFieldRow key={key} id={key} label={label}>
                <AreaFieldSkeleton />
              </AreaFieldRow>
            ))}
          </div>
        </AreaLoadingGroup>
      )}
    </AreaForm>
  );
}

export function TimeAccountSettingsSkeleton() {
  const { activeOrg } = useOrganization();
  return <TimeAccountSettingsPlaceholder admin={Boolean(activeOrg && canAdminister(activeOrg.role))} />;
}
