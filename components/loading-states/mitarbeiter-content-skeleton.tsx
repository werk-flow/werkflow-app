import { useId } from 'react';
import { InvitationsTableSkeleton } from '@/components/mitarbeiter/invitations-table-columns';
import {
  DirectoryContent,
  DirectoryFigures,
  type DirectoryTab,
} from '@/components/mitarbeiter/directory-frame';
import { MembersTableSkeleton } from '@/components/mitarbeiter/members-table-columns';
import { ListPreviewSkeleton } from '@/components/shared/list-result-frame';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

import { FormGroupBody, FormPair } from '@/components/shared/form-body';
import { ManagementFormColumn } from '@/components/mitarbeiter/management-row';
import { Field } from '@/components/ui/field';

function ManagementFormSkeleton({ form }: { form: 'teams' | 'qualifications' | 'grant' }) {
  const id = useId();
  const team = form === 'teams';
  const grant = form === 'grant';
  const field = (label: string, area = false) => (
    <Field label={label} density="form" htmlFor={id + label}>
      <Skeleton className={area ? 'min-h-22 md:min-h-18.5' : 'h-11 md:h-9'} />
    </Field>
  );
  const fields = (
    <>
      <FormPair>
        {field(team ? 'Name' : grant ? 'Mitarbeiter' : 'Art')}
        {field(team ? 'Beschreibung (optional)' : grant ? 'Fähigkeit oder Zertifizierung' : 'Name', team)}
      </FormPair>
      {!team && (
        <FormPair>
          {field(grant ? 'Gültig ab' : 'Hinweis vorher (Tage)')}
          {grant ? field('Gültig bis (optional)') : <></>}
        </FormPair>
      )}
      {grant && field('Operativer Hinweis (optional)', true)}
    </>
  );
  return (
    <ManagementFormColumn>
      <FormGroupBody
        id={id}
        title={team ? 'Team anlegen' : grant ? 'Eintrag zuordnen' : 'Organisationsvokabular'}
        description={
          team
            ? 'Teams gruppieren Mitarbeiter für die Planung. Sie ändern keine Berechtigungen.'
            : grant
              ? '„Bestätigt“ ist eine interne Prüfung und keine rechtliche Aussage. Nachweise werden in diesem Schritt nur als Status geführt.'
              : 'Lege nur Begriffe an, die ihr in der täglichen Planung verwendet. WerkFlow liefert keine rechtliche Bewertung.'
        }
        primary={team || grant}
        state={{
          kind: 'loading',
          sections: [{ fields }],
          submit: { label: team ? 'Team anlegen' : grant ? 'Eintrag speichern' : 'Anlegen' },
        }}
      />
    </ManagementFormColumn>
  );
}
export function MitarbeiterMenuSkeleton() {
  return (
    <div className="grid size-11 shrink-0 place-items-center md:size-9">
      <Skeleton className="size-4 md:size-9" />
    </div>
  );
}

export function InlineGrantSkeleton() {
  return (
    <div className="not-first:mt-7.5 2xl:hidden">
      <ManagementFormSkeleton form="grant" />
    </div>
  );
}

export function MitarbeiterContentSkeleton({ tab }: { tab: DirectoryTab }) {
  const rows =
    tab === 'teams' || tab === 'qualifications' ? (
      <>
        <ManagementFormSkeleton form={tab} />
        {tab === 'qualifications' && <InlineGrantSkeleton />}
      </>
    ) : tab === 'invitations' ? (
      <InvitationsTableSkeleton count={7} />
    ) : (
      <MembersTableSkeleton count={7} showActions />
    );
  return (
    <DirectoryContent
      tab={tab}
      figures={<DirectoryFigures totals={{ members: 0, working: 0 }} />}
      {...(tab !== 'teams' && {
        phoneFilter: (
          <ButtonSkeleton variant="outline">
            <svg />
            Filter
          </ButtonSkeleton>
        ),
        filters: (
          <ButtonSkeleton variant="outline">
            <svg />
            {tab === 'qualifications' ? 'Art' : 'Status'}: Alle
            <svg />
          </ButtonSkeleton>
        ),
      })}
      {...(tab === 'members' && { detail: <ListPreviewSkeleton /> })}
      {...(tab === 'qualifications' && { detail: <ManagementFormSkeleton form="grant" /> })}
      results={{ kind: 'loading', skeleton: rows }}
    />
  );
}
