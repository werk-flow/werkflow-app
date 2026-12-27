'use client';
import { useOrganization } from '@/components/organization/organization-context';
import { AreaForm, AreaFormGroup, AreaFieldRow } from '@/components/shared/area-form';
import { FormPair } from '@/components/shared/form-pair';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { canAdminister } from '@/lib/org/can-administer';
import { PAYROLL_CODE_ROWS } from '@/lib/time-accounts/payroll-mapping';

function PersonRows({ accounts = false }: { accounts?: boolean }) {
  return (
    <div className="divide-y">
      {['first', 'second', 'third'].map((key) => (
        <div
          key={key}
          className={
            accounts
              ? 'flex flex-col gap-x-4 gap-y-2 py-3.5 md:flex-row md:items-center md:justify-between'
              : 'flex items-center justify-between gap-3 py-3.5'
          }
        >
          <div className="space-y-1">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-40" />
          </div>
          <ButtonSkeleton variant="outline" size="sm">
            {accounts ? 'Zeitkonto korrigieren' : 'Regel ändern'}
          </ButtonSkeleton>
        </div>
      ))}
    </div>
  );
}
export function TimeAccountSettingsSkeleton() {
  const { activeOrg } = useOrganization();
  const admin = activeOrg && canAdminister(activeOrg.role);
  return (
    <AreaForm description="Jede Änderung gilt ab einem Datum. Frühere Versionen bleiben nachvollziehbar.">
      {admin && (
        <>
          <AreaFormGroup
            title="Arbeitszeitregel"
            state={{
              kind: 'loading',
              sections: [
                {
                  fields: (
                    <>
                      <Skeleton className="h-16 w-full" />
                      <Skeleton className="h-5 w-48" />
                      <Skeleton className="h-11 w-full" />
                      <FormPair>
                        <Skeleton className="h-16 w-full" />
                        <Skeleton className="h-16 w-full" />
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
                  ),
                },
              ],
            }}
          />
          <AreaFormGroup
            title="Individuelle Regeln"
            state={{ kind: 'loading', sections: [{ fields: <PersonRows /> }] }}
          />
        </>
      )}
      <AreaFormGroup
        title="Zeitkonten"
        state={{ kind: 'loading', sections: [{ fields: <PersonRows accounts /> }] }}
      />
      {admin && (
        <AreaFormGroup
          title="Lohnarten-Zuordnung"
          state={{
            kind: 'loading',
            sections: [
              {
                fields: (
                  <div className="divide-y">
                    {PAYROLL_CODE_ROWS.map(({ key, label }) => (
                      <AreaFieldRow key={key} id={key} label={label}>
                        <Skeleton className="h-11 w-full md:h-9" />
                      </AreaFieldRow>
                    ))}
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
