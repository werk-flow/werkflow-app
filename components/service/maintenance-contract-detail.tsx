import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { ClipboardList } from 'lucide-react';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { SubpageHeader } from '@/components/shared/subpage-header';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import {
  groupContractPlans,
  type MaintenanceContractDetail,
  type MaintenanceContractPlanPage,
} from '@/lib/maintenance/contract-page';
import { MAINTENANCE_COVERAGE_STATUS_LABELS, MAINTENANCE_PLAN_STATUS_LABELS } from '@/lib/maintenance/types';
import { isMaintenanceDueOverdue } from '@/lib/maintenance/overdue';
import { maintenancePlanSearchHref } from '@/lib/maintenance/workspace-page';
import { formatGermanDate } from '@/lib/utils';
import { Fact } from './fact';
import { MaintenanceContractPagination } from './maintenance-contract-pagination';

export function MaintenanceContractContent({
  detail,
  children,
}: {
  detail: MaintenanceContractDetail;
  children: ReactNode;
}) {
  const { coverage } = detail;
  return (
    <div className="space-y-6 wrap-anywhere">
      <LiveRouteRefresh
        tables={[
          'maintenance_coverages',
          'maintenance_plans',
          'maintenance_due_work',
          'clients',
          'client_sites',
          'installed_equipment',
        ]}
      />
      <SubpageHeader
        title={`Wartungsvertrag ${coverage.coverageNumber}`}
        description={
          <StatusPill domain="maintenanceCoverage" state={coverage.status}>
            {MAINTENANCE_COVERAGE_STATUS_LABELS[coverage.status]}
          </StatusPill>
        }
        actions={
          <Button asChild variant="outline">
            <Link href="/service/wartung">Zur Wartung</Link>
          </Button>
        }
      />
      <ContractFacts coverage={coverage} />
      <section aria-labelledby="contract-plans" className="space-y-4 border-t pt-4">
        <h3 id="contract-plans" className="font-semibold">
          Wartungspläne
        </h3>
        {children}
      </section>
    </div>
  );
}

export function MaintenanceContractPlans({ planPage }: { planPage: MaintenanceContractPlanPage }) {
  const { plans, page, total, today } = planPage;
  return (
    <>
      {plans.length === 0 ? (
        total === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="Noch keine Wartungspläne zugeordnet"
            reason="Ohne Plan entstehen aus diesem Vertrag keine Fälligkeiten."
            nextStep="Ordne in der Wartung einen Plan mit „Vertrag zuordnen“ diesem Vertrag zu."
          />
        ) : (
          <EmptyState
            icon={ClipboardList}
            title="Keine Wartungspläne auf dieser Seite"
            reason="Die Pläne dieses Vertrags stehen auf den vorigen Seiten."
            nextStep="Blättere zurück."
          />
        )
      ) : (
        <ContractPlanGroups plans={plans} today={today} />
      )}
      <MaintenanceContractPagination page={page} total={total} />
    </>
  );
}

function ContractFacts({ coverage }: Pick<MaintenanceContractDetail, 'coverage'>) {
  return (
    <dl className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Fact label="Vertragsnummer" value={coverage.coverageNumber} />
      <Fact label="Vertragsnummer im Altsystem" value={coverage.reference} />
      <div>
        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Kunde</dt>
        <dd className="mt-1 text-sm">
          <Link
            href={`/kunden/${coverage.clientId}`}
            className={cn('text-primary-text hover:underline', PRESS_FEEDBACK_CLASS)}
          >
            {coverage.clientName}
          </Link>
        </dd>
      </div>
      <Fact label="Einsatzort" value={coverage.siteName ?? 'Alle Einsatzorte'} />
      <Fact label="Gültig ab" value={formatGermanDate(coverage.validFrom, { empty: 'Nicht festgelegt' })} />
      <Fact label="Gültig bis" value={formatGermanDate(coverage.validUntil, { empty: 'Nicht festgelegt' })} />
      <Fact
        label="Kündigungsfrist prüfen am"
        value={formatGermanDate(coverage.noticeDate, { empty: 'Nicht festgelegt' })}
      />
      <Fact
        label="Verlängerung"
        value={formatGermanDate(coverage.renewalDate, { empty: 'Nicht festgelegt' })}
      />
      <Fact
        label="Interne Wiedervorlage"
        value={formatGermanDate(coverage.reviewDueDate, { empty: 'Nicht festgelegt' })}
      />
      <Fact
        label="Beschreibung"
        value={coverage.description}
        keepLineBreaks
        className="sm:col-span-2 lg:col-span-3"
      />
      <Fact
        label="Interne Notiz"
        value={coverage.operationalNote}
        keepLineBreaks
        className="sm:col-span-2 lg:col-span-3"
      />
    </dl>
  );
}

function ContractPlanGroups({ plans, today }: Pick<MaintenanceContractPlanPage, 'plans' | 'today'>) {
  return (
    <>
      {groupContractPlans(plans).map((group) => (
        <section key={group.siteId} aria-label={`Einsatzort ${group.siteName}`} className="space-y-2">
          <h4 className="text-sm font-semibold">{group.siteName}</h4>
          <div className="divide-y rounded-lg border shadow-xs">
            {group.plans.map((plan) => (
              <ListRow
                key={plan.id}
                asChild
                interactive
                variant="plain"
                className="flex flex-col items-stretch gap-2"
              >
                <Link href={maintenancePlanSearchHref(plan.planNumber)}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{plan.planNumber}</span>
                    <StatusPill domain="maintenancePlan" state={plan.archivedAt ? 'archived' : plan.status}>
                      {plan.archivedAt ? 'Archiviert' : MAINTENANCE_PLAN_STATUS_LABELS[plan.status]}
                    </StatusPill>
                  </div>
                  <span className="text-sm">
                    {plan.equipment.map((item) => `${item.equipmentNumber} · ${item.name}`).join(', ') ||
                      'Anlagen nicht erfasst'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <span>
                      {plan.intervalMonths === 1 ? 'Jeden Monat' : `Alle ${plan.intervalMonths} Monate`}
                    </span>
                    <span>
                      Nächste Fälligkeit: {formatGermanDate(plan.nextDueDate, { empty: 'Nicht festgelegt' })}
                    </span>
                    {plan.nextDueDate &&
                      isMaintenanceDueOverdue({ dueDate: plan.nextDueDate, status: 'open' }, today) && (
                        <StatusPill domain="maintenancePlanDue" state="overdue">
                          Überfällig
                        </StatusPill>
                      )}
                  </div>
                </Link>
              </ListRow>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
