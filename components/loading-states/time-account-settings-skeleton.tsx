'use client';
import { useOrganization } from '@/components/organization/organization-context';
import { AreaForm, AreaFormGroup, AreaFieldRow } from '@/components/shared/area-form';
import { FormPair } from '@/components/shared/form-pair';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Field } from '@/components/ui/field';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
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

function PersonRow({ account = false }: { account?: boolean }) {
  return (
    <div
      className={
        account
          ? 'flex flex-col gap-x-4 gap-y-2 py-3.5 md:flex-row md:items-center md:justify-between'
          : 'flex items-center justify-between gap-3 py-3.5'
      }
    >
      <div className="space-y-1">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-4 w-40" />
      </div>
      <ButtonSkeleton variant="outline" size="sm">
        {account ? 'Zeitkonto korrigieren' : 'Regel ändern'}
      </ButtonSkeleton>
    </div>
  );
}

function RuleFields() {
  return (
    <>
      {['standard', 'exception'].map((key) => (
        <div key={key} className="space-y-1">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-11 w-full" />
        </div>
      ))}
      <FormPair>
        <Field density="form" label={POLICY_NAME} required>
          <Skeleton className="h-11 w-full md:h-9" />
        </Field>
        <Field
          density="form"
          label={POLICY_DATE}
          required
          description={
            <span {...skeletonProps('block')}>
              <span className="invisible">{startDateHint('2000-01-01')}</span>
            </span>
          }
        >
          <Skeleton className="h-11 w-full md:h-9" />
        </Field>
      </FormPair>
      <div className="grid gap-2 sm:grid-cols-2">
        <ButtonSkeleton variant="outline" className="w-full">
          Standardversion bestätigen
        </ButtonSkeleton>
        <ButtonSkeleton variant="outline" className="w-full">
          Neue Ausnahmeregel anlegen
        </ButtonSkeleton>
      </div>
    </>
  );
}

/** Let the description itself reserve the lines it wraps onto, without displaying example data. */
function DescriptionSpace({ children }: { children: string }) {
  return (
    <Skeleton className="text-action">
      <span className="invisible">{children}</span>
    </Skeleton>
  );
}

/** Reserve a default and an exception with one version each, one person and an open account. */
export function TimeAccountSettingsPlaceholder({ admin }: { admin: boolean }) {
  return (
    <AreaForm description={SETTINGS_DESCRIPTION}>
      {admin && (
        <>
          <AreaFormGroup
            title="Arbeitszeitregel"
            description={POLICY_DESCRIPTION}
            state={{ kind: 'loading', sections: [{ fields: <RuleFields /> }] }}
          />
          <AreaFormGroup
            title="Individuelle Regeln"
            description={ASSIGNMENT_DESCRIPTION}
            state={{ kind: 'loading', sections: [{ fields: <PersonRow /> }] }}
          />
        </>
      )}
      <AreaFormGroup
        title="Zeitkonten"
        state={{
          kind: 'loading',
          sections: [
            {
              fields: admin ? (
                <div className="space-y-1">
                  <DescriptionSpace>{accountDescription(1, 1)}</DescriptionSpace>
                  <div className="space-y-5">
                    <Skeleton className="h-5 w-48" />
                    <PersonRow account />
                  </div>
                </div>
              ) : (
                <PersonRow account />
              ),
            },
          ],
        }}
      />
      {admin && (
        <AreaFormGroup
          title="Lohnarten-Zuordnung"
          state={{
            kind: 'loading',
            sections: [
              {
                fields: (
                  <div className="space-y-1">
                    <DescriptionSpace>{mappingDescription(null)}</DescriptionSpace>
                    <div className="divide-y">
                      {PAYROLL_CODE_ROWS.map(({ key, label }) => (
                        <AreaFieldRow key={key} id={key} label={label}>
                          <Skeleton className="h-11 w-full md:h-9" />
                        </AreaFieldRow>
                      ))}
                    </div>
                  </div>
                ),
              },
            ],
            submit: { label: 'Zuordnung bestätigen' },
          }}
        />
      )}
    </AreaForm>
  );
}

export function TimeAccountSettingsSkeleton() {
  const { activeOrg } = useOrganization();
  return <TimeAccountSettingsPlaceholder admin={Boolean(activeOrg && canAdminister(activeOrg.role))} />;
}
