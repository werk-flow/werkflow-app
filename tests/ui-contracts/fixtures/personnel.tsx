import { useEffect, useState } from 'react';
import { BannerProvider } from '@/components/ui/banner';
import { PersonnelLifecycleSection } from '@/components/mitarbeiter/personnel-lifecycle-section';
import { CalendarOrganizationContext } from '../calendar-service-boundaries';
import { personnelInitialData } from '../personnel-boundaries';
import { mountFixture } from '../mount-fixture';

/** One record; an event turns its viewer from Admin into Büro without a new mount, as a changed role does. */
function PersonnelContractFixture(): React.JSX.Element {
  const [canAdministerAccess, setCanAdministerAccess] = useState(
    window.uiContractPersonnelSetup?.canAdministerAccess ?? true,
  );
  useEffect(() => {
    const becomeOffice = () => setCanAdministerAccess(false);
    window.addEventListener('contract-personnel-becomes-office', becomeOffice);
    return () => window.removeEventListener('contract-personnel-becomes-office', becomeOffice);
  }, []);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <CalendarOrganizationContext value="00000000-0000-4000-8000-000000000001">
          <PersonnelLifecycleSection
            data={personnelInitialData}
            canManage={window.uiContractPersonnelSetup?.canManage ?? true}
            canAdministerAccess={canAdministerAccess}
          />
        </CalendarOrganizationContext>
      </main>
    </BannerProvider>
  );
}

mountFixture(<PersonnelContractFixture />);
