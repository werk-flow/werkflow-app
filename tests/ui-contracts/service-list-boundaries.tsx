import { ServiceCasesPageSkeleton } from '@/components/loading-states/service-cases-page-skeleton';
import { EquipmentPageSkeleton } from '@/components/loading-states/equipment-page-skeleton';
import { SERVICE_NAV_ITEMS } from '@/components/service/service-navigation';
import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { ListSubpageFrame } from '@/components/shared/list-subpage';
import { AreaNav } from '@/components/shared/area-nav';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { ContractPathname } from './service-boundaries';
// The lists „Servicefälle“ and „Anlagen“ on their real navigation, live read and rows. The spec answers each
// background read and each create; the create dialogs are outside this contract.
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { useEffect, useReducer } from 'react';
import { EquipmentCreateButton, EquipmentListContent } from '@/components/service/equipment-list-content';
import type { EquipmentCreateSubmission } from '@/components/service/use-equipment-form';
import {
  ServiceCaseCreateButton,
  ServiceCaseListContent,
} from '@/components/service/service-case-list-content';
import type { ServiceCaseCreateSubmission } from '@/components/service/use-service-case-form';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { Button } from '@/components/ui/button';
import { BannerProvider } from '@/components/ui/banner';
import { parseEquipmentListQuery } from '@/lib/installed-equipment/list-page';
import type { EquipmentListItem } from '@/lib/installed-equipment/types';
import { parseServiceCaseListQuery } from '@/lib/service-cases/list-page';
import type { ServiceCaseListItem } from '@/lib/service-cases/types';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { useSearchParams } from './list-navigation-service-boundaries';

type ServiceListContract = {
  /** Records a row opened through the router, not through its link. */
  opened: string[];
  reads: string[];
  /** Whether the server answers the next reads, the page's own included. */
  failing: boolean;
  loading: boolean;
  cases: ServiceCaseListItem[];
  equipment: EquipmentListItem[];
  /** Ends the running create. It joins the server's rows when it succeeds. */
  settleCreate: ((success: boolean) => void) | null;
};

declare global {
  interface Window {
    serviceListContract: ServiceListContract;
  }
}

const place = {
  clientId: 'client',
  clientName: 'Hausverwaltung Lindenhof',
  siteId: 'site',
  siteName: 'Lindenstraße 4',
  siteAddress: '12345 Musterstadt',
  version: 1,
};

function serviceCase(
  number: number,
  summary: string,
  more: Partial<ServiceCaseListItem> = {},
): ServiceCaseListItem {
  return {
    ...place,
    id: `case-${number}`,
    caseNumber: `SRV-2026-00${number}`,
    intakeType: 'direct',
    sourceRequestId: null,
    summary,
    urgency: 'normal',
    status: 'new',
    chargeContext: 'unknown',
    jobId: null,
    jobNumber: null,
    jobTitle: null,
    equipment: [],
    updatedAt: '2026-12-01T08:15:00.000Z',
    ...more,
  };
}

function device(number: number, name: string, more: Partial<EquipmentListItem> = {}): EquipmentListItem {
  return {
    ...place,
    id: `device-${number}`,
    equipmentNumber: `ANL-2026-00${number}`,
    name,
    category: 'heat_generation',
    subtype: null,
    state: 'active',
    manufacturer: null,
    model: null,
    locationDetail: null,
    parentEquipmentId: null,
    archivedAt: null,
    voidedAt: null,
    identifiers: [],
    ...more,
  };
}

window.serviceListContract = {
  opened: [],
  reads: [],
  failing: false,
  loading: false,
  settleCreate: null,
  cases: [
    serviceCase(2, 'Heizung im Dachgeschoss wird nicht warm', {
      urgency: 'hoch',
      status: 'follow_up_required',
      jobId: 'job',
      jobNumber: 'A-2026-014',
      jobTitle: 'Therme prüfen',
      equipment: [
        {
          id: 'device-1',
          equipmentNumber: 'ANL-2026-001',
          name: 'Gastherme Keller',
          manufacturer: null,
          model: null,
          locationDetail: null,
        },
      ],
    }),
    serviceCase(1, 'Wasserhahn tropft'),
  ],
  equipment: [
    device(1, 'Gastherme Keller', {
      subtype: 'gas_boiler',
      manufacturer: 'Musterwerk',
      model: 'GT 20',
      locationDetail: 'Heizraum',
      identifiers: [{ id: 'serial', identifierType: 'serial_number', value: 'SN-4711', issuer: null }],
    }),
    device(2, 'Lüftung Laden', { category: 'ventilation', state: 'inactive' }),
    device(3, 'Alter Speicher', { archivedAt: '2026-11-01T08:00:00.000Z' }),
  ],
};

function casePage(input: Record<string, string>) {
  const { search, status, page } = parseServiceCaseListQuery(input);
  const cases = window.serviceListContract.cases.filter(
    (item) =>
      item.summary.includes(search) && (status === 'open' || status === 'all' || item.status === status),
  );
  return {
    cases: cases.slice((page - 1) * LIST_PAGE_SIZE, page * LIST_PAGE_SIZE),
    total: cases.length,
    hasAnyCase: window.serviceListContract.cases.length > 0,
  };
}

function equipmentPage(input: Record<string, string>) {
  const { search, category, includeArchived, page } = parseEquipmentListQuery(input);
  const equipment = window.serviceListContract.equipment.filter(
    (item) =>
      item.name.includes(search) &&
      (category === 'all' || item.category === category) &&
      (includeArchived || !item.archivedAt),
  );
  return {
    equipment: equipment.slice((page - 1) * LIST_PAGE_SIZE, page * LIST_PAGE_SIZE),
    total: equipment.length,
    hasAnyEquipment: window.serviceListContract.equipment.length > 0,
  };
}

/** `@/lib/data/background-read-client` for both lists: the committed URL is the query they read. */
export async function readServiceListContract(
  kind: 'service-case-page' | 'equipment-page',
): Promise<unknown> {
  const contract = window.serviceListContract;
  contract.reads.push(kind);
  if (contract.failing) return { success: false, error: 'fetch_failed' };
  const input = Object.fromEntries(new URLSearchParams(window.location.search));
  return { success: true, page: kind === 'equipment-page' ? equipmentPage(input) : casePage(input) };
}

export function useOrganization(): { activeOrgId: string } {
  return { activeOrgId: 'organization' };
}

export function useRouter(): { push: (href: string) => void; prefetch: () => void } {
  return { push: (href) => window.serviceListContract.opened.push(href), prefetch: () => undefined };
}

type DialogProps<Submission> = {
  onOpenChange: (open: boolean) => void;
  onSubmitted: (submission: Submission) => void;
};

function createResult(join: () => void): ServiceCaseCreateSubmission['result'] {
  return new Promise((resolve) => {
    window.serviceListContract.settleCreate = (success) => {
      if (success) join();
      resolve(
        success
          ? { success }
          : { success, error: 'fetch_failed', message: 'Das Speichern ist fehlgeschlagen.' },
      );
    };
  });
}

export function ServiceCaseFormDialog({
  onOpenChange,
  onSubmitted,
}: DialogProps<ServiceCaseCreateSubmission>): React.JSX.Element {
  function save(): void {
    const draft = serviceCase(3, 'Neuer Wasserschaden');
    onSubmitted({ draft, result: createResult(() => window.serviceListContract.cases.unshift(draft)) });
    onOpenChange(false);
  }
  return <Button onClick={save}>Speichern</Button>;
}

export function EquipmentFormDialog({
  onOpenChange,
  onSubmitted,
}: DialogProps<EquipmentCreateSubmission>): React.JSX.Element {
  function save(): void {
    const draft = device(4, 'Neue Wärmepumpe');
    onSubmitted({ draft, result: createResult(() => window.serviceListContract.equipment.push(draft)) });
    onOpenChange(false);
  }
  return <Button onClick={save}>Speichern</Button>;
}

/** The page's own read for the committed URL. A route refresh runs it again. */
export function ServiceListContractFixture({ list }: { list: 'cases' | 'equipment' }): React.JSX.Element {
  const input = Object.fromEntries(useSearchParams());
  const [, readAgain] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    window.addEventListener(ROUTE_REFRESH_EVENT, readAgain);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, readAgain);
  }, []);
  const failed = window.serviceListContract.failing;
  const cases = list === 'cases';
  const Create = cases ? ServiceCaseCreateButton : EquipmentCreateButton;
  const Loading = cases ? ServiceCasesPageSkeleton : EquipmentPageSkeleton;
  const content = (
    <PageShell>
      <PageHeader title="Service" nav={<AreaNav items={SERVICE_NAV_ITEMS} ariaLabel="Servicebereiche" />} />
      <PageBody>
        {window.serviceListContract.loading ? (
          <Loading />
        ) : (
          <ListSubpageFrame copy={SERVICE_SUBPAGES[list]} button={(label) => <Create>{label}</Create>}>
            {cases ? (
              <ServiceCaseListContent
                initialPage={failed ? null : casePage(input)}
                query={parseServiceCaseListQuery(input)}
              />
            ) : (
              <EquipmentListContent
                initialPage={failed ? null : equipmentPage(input)}
                query={parseEquipmentListQuery(input)}
              />
            )}
          </ListSubpageFrame>
        )}
      </PageBody>
    </PageShell>
  );
  return (
    <ContractPathname.Provider value={cases ? '/service/faelle' : '/service/anlagen'}>
      <RealtimeProvider>
        <BannerProvider>
          <main className="h-dvh">{content}</main>
        </BannerProvider>
      </RealtimeProvider>
    </ContractPathname.Provider>
  );
}
