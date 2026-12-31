import { FieldWorkPackExecutionSection } from '@/components/auftraege/work-pack/field-work-pack-execution-section';
import { useEffect, useState } from 'react';
import { WorkLifecycleCard } from '@/components/auftraege/lifecycle/work-lifecycle-card';
import { OFFICE_WORK } from '@/components/auftraege/lifecycle/work-lifecycle-office';
import { jobStatusPill } from '@/components/auftraege/job-status';
import { contractDispatchCards } from './lifecycle-boundaries';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

/** The card as a manager's job page shows it, or with `fieldMode` as the assigned worker's work pack does. */
export function LifecycleRouteFixture({ fieldMode = false }: { fieldMode?: boolean }): React.JSX.Element {
  const [routeSnapshot, setRouteSnapshot] = useState(window.uiContractLifecycle.snapshot);
  useEffect(() => {
    const reconcile = (): void => setRouteSnapshot(structuredClone(window.uiContractLifecycle.snapshot));
    window.addEventListener(ROUTE_REFRESH_EVENT, reconcile);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, reconcile);
  }, []);
  if (typeof window.uiContractFieldTabs === 'string') {
    // The page read recovers on the first route refresh, with no pending dispatch.
    const unavailable =
      window.uiContractFieldTabs === 'dispatch-error' &&
      routeSnapshot === window.uiContractLifecycle.snapshot;
    return (
      <FieldWorkPackExecutionSection
        jobId={routeSnapshot.targetId}
        jobTitle="Prüfauftrag"
        initialDispatchCards={unavailable ? undefined : contractDispatchCards()}
        initialDispatchError={unavailable ? 'Die Einsatzdaten konnten nicht geladen werden.' : null}
        lifecycleSnapshot={routeSnapshot}
        readOnly={false}
      />
    );
  }
  return (
    <section aria-label="Arbeitsstand und Auftragsdetails">
      <output aria-label="Auftragsstatus">
        {jobStatusPill({ status: 'nicht_bearbeitet', executionState: routeSnapshot.executionState }).children}
      </output>
      <WorkLifecycleCard
        initialSnapshot={routeSnapshot}
        targetLabel="Prüfauftrag"
        isManager={!fieldMode}
        fieldMode={fieldMode}
        office={fieldMode ? undefined : { work: OFFICE_WORK }}
      />
    </section>
  );
}
