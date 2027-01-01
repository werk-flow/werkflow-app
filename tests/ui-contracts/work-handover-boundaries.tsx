import { useEffect, useState } from 'react';

import type { WorkHandoverGates } from '@/components/auftraege/handover/work-handover-gates';
import { WorkHandoverNextStep } from '@/components/auftraege/handover/work-handover-next-step';
import { WorkHandoverRead } from '@/components/auftraege/handover/work-handover-read';
import {
  WorkHandoverArea,
  workHandoverFacts,
  WorkHandoverWorkLink,
} from '@/components/auftraege/handover/work-handover-record';
import { WorkHandoverSection } from '@/components/auftraege/handover/work-handover-review';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { firstOpenWorkspace } from './example-handover';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

declare global {
  interface Window {
    /** Set by a spec's init script: the job has no content to hand over yet. */
    uiContractHandoverWithoutSources?: boolean;
    /** Renders the review with the props a revalidating action's answer carries. */
    uiContractHandoverServerRender?: (
      patch: Partial<WorkHandoverWorkspace>,
      gates?: Partial<WorkHandoverGates>,
    ) => void;
    /** Renders the page with a read that failed. The next route refresh succeeds. */
    uiContractHandoverReadFails?: () => void;
  }
}

const JOB_HREF = '/auftraege/AUF-2026-163';
const REVIEWER = {
  id: '9a000000-0000-4000-8000-000000000166',
  firstName: 'Erika',
  lastName: 'Muster',
  email: 'erika.muster@example.test',
  avatarPath: null,
  avatarUrl: null,
};
const NO_OPEN_CHECKS: WorkHandoverGates = { activeClocks: 0, overrideable: [], warnings: [], unassessed: [] };

/** The handover review of a job opened for the first time. */
export function WorkHandoverContractFixture(): React.JSX.Element {
  const [workspace, setWorkspace] = useState(() =>
    firstOpenWorkspace(!window.uiContractHandoverWithoutSources),
  );
  const [gates, setGates] = useState(NO_OPEN_CHECKS);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    window.uiContractHandoverServerRender = (patch, nextGates) => {
      setWorkspace((current) => ({ ...current, ...patch }));
      if (nextGates) setGates({ ...NO_OPEN_CHECKS, ...nextGates });
    };
    window.uiContractHandoverReadFails = () => setFailed(true);
    const succeed = () => setFailed(false);
    window.addEventListener(ROUTE_REFRESH_EVENT, succeed);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, succeed);
  }, []);
  const review = (
    <WorkHandoverArea>
      <WorkHandoverSection
        initialWorkspace={workspace}
        gates={gates}
        callHref={null}
        facts={workHandoverFacts(workspace, null)}
        workLink={<WorkHandoverWorkLink targetType={workspace.targetType} href={JOB_HREF} />}
        nextStep={<WorkHandoverNextStep targetType={workspace.targetType} href={JOB_HREF} />}
      />
    </WorkHandoverArea>
  );
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <UserProfileProvider initialProfile={REVIEWER}>
        {failed ? (
          <WorkHandoverRead review={null} failure={<p>Die Übergabe konnte nicht geladen werden</p>} />
        ) : (
          <WorkHandoverRead review={review} />
        )}
      </UserProfileProvider>
    </main>
  );
}
