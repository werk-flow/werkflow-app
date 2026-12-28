import { Activity, useState, type ReactElement } from 'react';

import { OrganizationProvider } from '@/components/organization/organization-context';
import { DocumentSettings } from '@/components/settings/document-settings';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import {
  EMPTY_COMPANY_PROFILE_DETAILS,
  type CompanyDocumentProfile,
  type StoredCompanyFile,
} from '@/lib/company-profile/profile';

// Einstellungen → Dokumente & Briefpapier for two organizations whose
// profiles have the same version. The buttons above the page stand in for the
// route's refresh: „Organisation wechseln“ after the active organization
// changed, „Erste Seite weg“ and „Anderes Logo“ after another session changed
// a file, which keeps the version, „Neue Version“ after a save, and „Lesen
// scheitert“ for a refresh whose read failed, until it is pressed again.
const ORGANIZATION_A = 'contract-organization-a';
const ORGANIZATION_B = 'contract-organization-b';
const COMPANY_NAMES = {
  [ORGANIZATION_A]: 'Haustechnik Sonnenberg GmbH',
  [ORGANIZATION_B]: 'Haustechnik Lindenhof GmbH',
};

const fileOf = (name: string): StoredCompanyFile => ({
  storagePath: `${ORGANIZATION_A}/briefpapier/${name}`,
  mimeType: 'image/png',
});
type Files = CompanyDocumentProfile['files'];
const NO_FILES: Files = { logo: null, stationery_first: null, stationery_following: null };

function DocumentSettingsFixture({ initialFiles }: { initialFiles: Files }): ReactElement {
  const [organizationId, setOrganizationId] = useState<keyof typeof COMPANY_NAMES>(ORGANIZATION_A);
  const [files, setFiles] = useState(initialFiles);
  const [version, setVersion] = useState(3);
  const [hidden, setHidden] = useState(false);
  const [failed, setFailed] = useState(false);
  const refreshes = {
    'Organisation wechseln': () => {
      setOrganizationId(ORGANIZATION_B);
      setFiles(initialFiles.stationery_first ? initialFiles : NO_FILES);
    },
    'Erste Seite weg': () => setFiles({ ...files, stationery_first: null }),
    'Anderes Logo': () => setFiles({ ...files, logo: fileOf('contract-other-logo/logo') }),
    'Neue Version': () => setVersion(version + 1),
    'Seite wechseln': () => setHidden(!hidden),
    'Lesen scheitert': () => setFailed(!failed),
  };
  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={[
          {
            orgId: ORGANIZATION_A,
            name: COMPANY_NAMES[ORGANIZATION_A],
            uniqueCode: ORGANIZATION_A,
            role: 'buero',
            joinedAt: '2026-09-01T00:00:00Z',
          },
        ]}
        initialActiveOrgId={ORGANIZATION_A}
        initialActiveOrgCookieNeedsSync={false}
      >
        <h1>Komponentenverträge</h1>
        {Object.entries(refreshes).map(([name, refresh]) => (
          <Button key={name} type="button" onClick={refresh}>
            {name}
          </Button>
        ))}
        <Activity mode={hidden ? 'hidden' : 'visible'}>
          <main>
            <DocumentSettings
              organizationId={organizationId}
              profile={
                failed
                  ? null
                  : {
                      version,
                      updatedAt: null,
                      details: {
                        ...EMPTY_COMPANY_PROFILE_DETAILS,
                        companyName: COMPANY_NAMES[organizationId],
                      },
                      files,
                    }
              }
            />
          </main>
        </Activity>
      </OrganizationProvider>
    </BannerProvider>
  );
}

/** Both organizations have stationery for the first page. */
export function CompanyProfileContractFixture(): ReactElement {
  return (
    <DocumentSettingsFixture
      initialFiles={{ ...NO_FILES, stationery_first: fileOf('contract-first/stationery_first') }}
    />
  );
}

/** A has a logo, B has none. */
export function CompanyLetterheadContractFixture(): ReactElement {
  return <DocumentSettingsFixture initialFiles={{ ...NO_FILES, logo: fileOf('contract-logo/logo') }} />;
}
