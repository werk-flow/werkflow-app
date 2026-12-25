import { useEffect, useState, type ComponentProps } from 'react';

import { OrganizationProvider } from '@/components/organization/organization-context';
import { OrganizationExportSection } from '@/components/settings/organization-export/organization-export-section';
import { BannerProvider } from '@/components/ui/banner';
import type { OrganizationExportPartView } from '@/lib/org-export/view';
import { CONTRACT_PART_IDS } from './organization-export-service-boundaries';

type OrganizationExportRead = ComponentProps<typeof OrganizationExportSection>;
declare global {
  interface Window {
    /** Renders the page that a write's answer brings along. */
    uiContractExportAnswered?: () => void;
    /** Counts the answers whose page the spec renders itself; without it each one shows at once. */
    uiContractHeldExportAnswers?: number;
    /** Renders another read of the page, as a refresh or an organization switch would. */
    uiContractOrganizationExports: ((change: Partial<OrganizationExportRead>) => void) | null;
  }
}

const ORGANIZATION_ID = '00000000-0000-4000-8000-0000000000a1';
const [dataPart, filePart] = CONTRACT_PART_IDS;
const UNBUILT = { state: 'pending', expiresAt: null, failureReason: null } as const;
const PARTS: OrganizationExportPartView[] = [
  { id: dataPart, partNumber: 1, kind: 'data', fileCount: 0, fileBytes: 0, ...UNBUILT },
  { id: filePart, partNumber: 2, kind: 'files', fileCount: 2, fileBytes: 2048, ...UNBUILT },
];

const READ: OrganizationExportRead = {
  organizationId: ORGANIZATION_ID,
  exports: [
    {
      id: 'contract-export',
      requestedAt: '2026-11-08T09:00:00.000Z',
      fileCount: 2,
      fileBytes: 2048,
      parts: PARTS,
    },
  ],
};

/** Einstellungen → Datenexport with one export whose two parts are not built yet. */
export function OrganizationExportContractFixture(): React.JSX.Element {
  const [read, setRead] = useState(READ);
  useEffect(() => {
    window.uiContractExportAnswered = () => {
      if (window.uiContractHeldExportAnswers !== undefined) window.uiContractHeldExportAnswers += 1;
      else setRead((current) => ({ ...current, exports: current.exports && [...current.exports] }));
    };
    window.uiContractOrganizationExports = (change) => setRead((current) => ({ ...current, ...change }));
  }, []);
  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={[
          {
            orgId: ORGANIZATION_ID,
            name: 'Musterbetrieb Haustechnik GmbH',
            uniqueCode: ORGANIZATION_ID,
            role: 'admin',
            joinedAt: '2026-09-01T00:00:00Z',
          },
        ]}
        initialActiveOrgId={ORGANIZATION_ID}
        initialActiveOrgCookieNeedsSync={false}
      >
        <main>
          <OrganizationExportSection {...read} />
        </main>
      </OrganizationProvider>
    </BannerProvider>
  );
}
