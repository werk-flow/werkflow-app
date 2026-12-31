'use client';

import type { ReactElement, ReactNode } from 'react';

import type { RecordAction } from '@/components/shared/record-actions';
import { section } from '@/components/shared/record-groups';
import { RecordPage } from '@/components/shared/record-page';
import type { StandardRecord } from '@/components/shared/record-page-frame';
import { Section, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { StatusPill } from '@/components/ui/badge';
import { useGroupRead } from '@/hooks/use-group-read';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { MaintenanceContractDetail, MaintenanceContractPlanPage } from '@/lib/maintenance/contract-page';
import { MAINTENANCE_COVERAGE_STATUS_LABELS } from '@/lib/maintenance/types';
import { caseContactLinks } from '@/lib/service-cases/contact-links';
import { MaintenanceContractDocuments } from './maintenance-contract-documents';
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

type Stale = ReturnType<typeof useGroupRead>['stale'];

/** The header owns the notice and the retry of the contract's own read. */
function contractState(
  detail: MaintenanceContractDetail,
  stale: Stale,
  plans: ReactElement,
): StandardRecord['state'] {
  const { coverage, site } = detail;
  const links = site && caseContactLinks(site, stale.stale);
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
    main: [{ id: 'plaene', region: plans }],
    facts: [
      section('kunde', 'Kunde', guarded(<ContractCustomer coverage={coverage} />)),
      section('einsatzort', 'Einsatzort', guarded(<ContractSite site={site} stale={stale.stale} />)),
      section('vertrag', 'Vertrag', guarded(<ContractFacts facts={contractFacts(coverage)} />)),
    ],
    side: {
      afterMain: [
        section('beschreibung', 'Beschreibung', guarded(<ContractText>{coverage.description}</ContractText>)),
        section('notiz', 'Interne Notiz', guarded(<ContractText>{coverage.operationalNote}</ContractText>)),
      ],
      afterFacts: [{ id: 'dokumente', region: <MaintenanceContractDocuments coverage={coverage} /> }],
    },
  };
}

/** The contract keeps its last read. Plans and files have reads and failures of their own. */
export function MaintenanceContractContent({
  coverageNumber,
  detail,
  plans,
}: {
  coverageNumber: string;
  /** Null when this render could not read the contract. */
  detail: MaintenanceContractDetail | null;
  plans: ReactElement;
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
    ],
  });
  const { shown, stale } = useGroupRead(detail, coverageNumber);
  return (
    <RecordPage
      variant="standard"
      back={contractBack}
      number={coverageNumber}
      fallback={contractTitle(coverageNumber)}
      state={
        shown
          ? contractState(shown, stale, plans)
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
    <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
      <Section title={plansTitle} count={shown.total} state={plansState(shown)} />
      <MaintenanceContractPagination page={shown.page} total={shown.total} />
    </StaleRegion>
  );
}
