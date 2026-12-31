import { QualificationManagementSection } from '@/components/mitarbeiter/qualification-management-section';
import { TeamManagementSection } from '@/components/mitarbeiter/team-management-section';
import { useRouteProps } from '../route-props';
import { readQualifications } from '../qualification-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

function TeamQualificationHost(): React.JSX.Element {
  const workspace = useRouteProps(readQualifications);
  return (
    <>
      <section aria-label="Teams">
        <TeamManagementSection
          teams={workspace.teams}
          teamMemberships={workspace.teamMemberships}
          employees={workspace.employees}
        />
      </section>
      <section aria-label="Qualifikationen">
        <QualificationManagementSection
          capabilities={workspace.capabilities}
          employeeCapabilities={workspace.employeeCapabilities}
          employees={workspace.employees}
          apprenticeWarningEnabled={false}
          isAdmin
        />
      </section>
    </>
  );
}

mountFixture(
  <ContractPage>
    <TeamQualificationHost />
  </ContractPage>,
);
