'use client';

import { Fragment, type ReactElement, type ReactNode } from 'react';
import { MapPin } from 'lucide-react';

import { FactLine } from '@/components/shared/fact-line';
import type { RecordAction } from '@/components/shared/record-actions';
import { section } from '@/components/shared/record-groups';
import { RecordPage } from '@/components/shared/record-page';
import type { StandardRecord } from '@/components/shared/record-page-frame';
import { Section, type RegionState } from '@/components/shared/section';
import { DEFAULT_STALE_NOTICE, StaleRegion } from '@/components/shared/stale-region';
import { StatusPill } from '@/components/ui/badge';
import { useGroupRead } from '@/hooks/use-group-read';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { MaintenanceContractDetail, MaintenanceContractPlanPage } from '@/lib/maintenance/contract-page';
import { MAINTENANCE_COVERAGE_STATUS_LABELS } from '@/lib/maintenance/types';
import { caseContactLinks } from '@/lib/service-cases/contact-links';
import type { SiteContact } from '@/lib/service-cases/site-contact';
import { MaintenanceContractPagination } from './maintenance-contract-pagination';
import {
  ContractCustomer,
  ContractFacts,
  ContractPlanGroups,
  ContractSite,
  ContractStaleNotice,
  ContractText,
} from './maintenance-contract-parts';
import {
  contractBack,
  contractFacts,
  contractTitle,
  EVERY_SITE,
  noPlans,
  noPlansOnPage,
  plansTitle,
} from './maintenance-contract-record';
import { callContact, routeToSite } from './service-case-record';

type Read<T> = ReturnType<typeof useGroupRead<T>>;

/** The one site's address and contact have a read of their own, so its failure hides nothing else. */
function siteState(name: string | null, { shown, stale }: Read<SiteContact>, noticed: boolean): RegionState {
  if (name === null) return { kind: 'ready', content: <FactLine icon={MapPin}>{EVERY_SITE}</FactLine> };
  if (!shown) return { kind: 'failed', message: 'Einsatzort konnte nicht geladen werden' };
  return {
    kind: 'ready',
    content: (
      <StaleRegion stale={stale.stale} onRetry={stale.onRetry} notice={noticed ? null : DEFAULT_STALE_NOTICE}>
        <ContractSite name={name} site={shown} stale={stale.stale} />
      </StaleRegion>
    ),
  };
}

/** The header owns the notice and the retry of the contract's own read. */
function contractState(
  { coverage }: MaintenanceContractDetail,
  stale: Read<MaintenanceContractDetail>['stale'],
  site: Read<SiteContact>,
  plans: ReactElement,
  documents: ReactElement,
): StandardRecord['state'] {
  const links = site.shown && caseContactLinks(site.shown, site.stale.stale);
  const quick: RecordAction[] = [];
  if (links?.phone) quick.push({ ...callContact, href: links.phone });
  if (links?.route) quick.push({ ...routeToSite, href: links.route });
  const guarded = (content: ReactNode) => (
    <StaleRegion stale={stale.stale} onRetry={stale.onRetry} notice={null}>
      {content}
    </StaleRegion>
  );
  return {
    kind: 'ready',
    title: contractTitle(coverage.coverageNumber),
    badges: (
      <StatusPill domain="maintenanceCoverage" state={coverage.status}>
        {MAINTENANCE_COVERAGE_STATUS_LABELS[coverage.status]}
      </StatusPill>
    ),
    customer: coverage.clientName,
    address: coverage.siteName ?? EVERY_SITE,
    feedback: stale.stale && <ContractStaleNotice onRetry={stale.onRetry} />,
    quick,
    // Another contract under the same number starts its plans and files anew.
    main: [{ id: 'plaene', region: <Fragment key={coverage.id}>{plans}</Fragment> }],
    facts: [
      section('kunde', 'Kunde', guarded(<ContractCustomer coverage={coverage} />)),
      { id: 'einsatzort', title: 'Einsatzort', state: siteState(coverage.siteName, site, stale.stale) },
      section('vertrag', 'Vertrag', guarded(<ContractFacts facts={contractFacts(coverage)} />)),
    ],
    side: {
      afterMain: [
        section('beschreibung', 'Beschreibung', guarded(<ContractText>{coverage.description}</ContractText>)),
        section('notiz', 'Interne Notiz', guarded(<ContractText>{coverage.operationalNote}</ContractText>)),
      ],
      afterFacts: [{ id: 'dokumente', region: <Fragment key={coverage.id}>{documents}</Fragment> }],
    },
  };
}

/** The contract keeps its last read. Plans and files have reads and failures of their own. */
export function MaintenanceContractContent({
  coverageNumber,
  detail,
  plans,
  documents,
}: {
  coverageNumber: string;
  /** Null when this render could not read the contract. */
  detail: MaintenanceContractDetail | null;
  plans: ReactElement;
  documents: ReactElement;
}) {
  useRealtimeRouterRefresh({
    tables: [
      'maintenance_coverages',
      'maintenance_plans',
      'maintenance_due_work',
      'clients',
      'client_contacts',
      'client_sites',
      'installed_equipment',
      // What a file of the contract can also be linked to: its row names it.
      'client_requests',
      'employee_records',
      'job_assignments',
      'jobs',
      'offers',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
      'profile_signals',
      'projects',
      'service_cases',
    ],
  });
  const { shown, stale } = useGroupRead(detail, coverageNumber);
  // A contract that moves to another site never keeps the old one's address or contact.
  const site = useGroupRead(detail?.site ?? null, shown?.coverage.siteId ?? undefined);
  return (
    <RecordPage
      variant="standard"
      back={contractBack}
      number={coverageNumber}
      fallback={contractTitle(coverageNumber)}
      state={
        shown
          ? contractState(shown, stale, site, plans, documents)
          : { kind: 'failed', message: 'Der Wartungsvertrag konnte nicht geladen werden' }
      }
    />
  );
}

function plansState({ plans, total, today }: MaintenanceContractPlanPage): RegionState {
  if (plans.length > 0) return { kind: 'ready', content: <ContractPlanGroups plans={plans} today={today} /> };
  return { kind: 'empty', empty: total === 0 ? noPlans : noPlansOnPage };
}

export function MaintenanceContractPlans({ planPage }: { planPage: MaintenanceContractPlanPage | null }) {
  const { shown, stale } = useGroupRead(planPage);
  if (!shown)
    return (
      <Section
        title={plansTitle}
        state={{ kind: 'failed', message: 'Die Wartungspläne konnten nicht geladen werden' }}
      />
    );
  return (
    <StaleRegion
      stale={stale.stale}
      onRetry={stale.onRetry}
      notice="Die Wartungspläne konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell."
    >
      <Section title={plansTitle} count={shown.total} state={plansState(shown)} />
      <MaintenanceContractPagination page={shown.page} total={shown.total} />
    </StaleRegion>
  );
}
