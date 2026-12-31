import { startTransition, useEffect } from 'react';
import { MitarbeiterTabs } from '@/components/mitarbeiter/mitarbeiter-tabs';
import { MitarbeiterPageSkeleton } from '@/components/loading-states/mitarbeiter-page-skeleton';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { memberStatusOf, type MemberStatus } from '@/lib/time-tracking/member-day';
import { ROUTE_REFRESH_EVENT } from '../route-refresh-event';
import { useRouteProps } from '../route-props';
import { readQualifications } from '../qualification-fixture';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

declare global {
  interface Window {
    directoryContract: DirectoryContract;
  }
}

type DirectoryContract = React.ComponentProps<typeof MitarbeiterTabs> & {
  loading: boolean;
  statusMap: Record<string, MemberStatus>;
};

const policy = getDefaultTimeTrackingSettings('contract-organization');

const joined = '2026-01-01T10:00:00Z';

const day = memberStatusOf([], policy, '2026-01-01');

function readDirectory(): DirectoryContract {
  window.directoryContract ??= {
    loading: false,
    membersFailed: false,
    invitesFailed: false,
    failedRegions: [],
    members: [
      {
        user_id: 'admin',
        role: 'admin',
        first_name: 'Ada',
        last_name: 'Adler',
        email: 'ada@example.test',
        joined_at: joined,
      },
      {
        user_id: 'worker',
        role: 'employee',
        first_name: 'Tim',
        last_name: 'Tanner',
        email: 'tim@example.test',
        joined_at: joined,
      },
    ],
    invites: [
      {
        id: 'one',
        email: 'einladung@example.test',
        status: 'pending',
        invited_role: 'employee',
        created_at: joined,
        expires_at: '2999-01-01T00:00:00Z',
        accepted_at: null,
      },
    ],
    joinRequests: [{ id: 'request', name: 'Rita Requester', email: null, requestedAt: joined }],
    personnelEntries: [],
    personnelProfileNames: {},
    removalBlockedByUserId: {},
    nextHolderAccessChangeAt: null,
    currentUserId: 'admin',
    currentUserRole: 'admin',
    organizationId: 'contract-organization',
    breakPolicy: policy,
    statusMap: { admin: { ...day, status: 'working', isClockedIn: true }, worker: day },
    qualificationWorkspace: { ...readQualifications(), isAdmin: true, apprenticeWarningEnabled: false },
  };
  return structuredClone(window.directoryContract);
}

function DirectoryHost() {
  const props = useRouteProps(readDirectory);
  // Next updates its search parameter context after a native history push, in a transition.
  useEffect(() => {
    const back = () => {
      window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
    };
    const push = history.pushState.bind(history);
    history.pushState = (...args) => {
      push(...args);
      startTransition(back);
    };
    window.addEventListener('popstate', back);
    return () => {
      history.pushState = push;
      window.removeEventListener('popstate', back);
    };
  }, []);
  return props.loading ? <MitarbeiterPageSkeleton /> : <MitarbeiterTabs {...props} />;
}

mountFixture(
  <ContractPage>
    <DirectoryHost />
  </ContractPage>,
);
