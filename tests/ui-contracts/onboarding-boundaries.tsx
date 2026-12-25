// The onboarding screens and the switcher's join dialog on inert identity actions: each write waits at the
// write gate until the spec answers it, and the live read of a join request answers what the spec set.
import { useEffect, useReducer, useState } from 'react';

import CreateOrganizationLoading from '@/app/onboarding/create-organization/loading';
import { CreateOrganizationScreen } from '@/app/onboarding/create-organization/create-organization-screen';
import { GuardLoading } from '@/app/onboarding/guard-loading';
import JoinOrganizationLoading from '@/app/onboarding/join-organization/loading';
import { JoinOrganizationScreen } from '@/app/onboarding/join-organization/join-organization-screen';
import PrestartTasksLoading from '@/app/onboarding/meine-aufgaben/loading';
import PersonnelPrestartPage from '@/app/onboarding/meine-aufgaben/page';
import OnboardingStartLoading from '@/app/onboarding/start/loading';
import { OnboardingChoices } from '@/app/onboarding/start/onboarding-choices';
import { JoinOrgDialog } from '@/components/organization/join-org-dialog';
import { StandaloneScreen } from '@/components/shared/standalone-screen';
import { BannerProvider } from '@/components/ui/banner';
import type { ActionResult } from '@/lib/action-result';
import type { deleteAccount as deleteAccountAction } from '@/lib/auth/actions';
import type { createOrganization as createOrganizationAction } from '@/lib/org/actions';
import type { JoinRequestStatus, OwnJoinRequest } from '@/lib/org/types';
import type { requestOrganizationJoin as requestJoinAction } from '@/lib/org/join-request-actions';
import { holdWrite } from './held-write-boundary';

export type OnboardingContract = {
  view: 'start' | 'join' | 'create' | 'prestart' | 'join-dialog';
  /** What stands in for the page: the layout's wait for its guard, or the route's loading page. */
  phase?: 'guard' | 'loading';
  organizationName?: string;
  /** The request the page starts from. */
  latest?: Extract<JoinRequestStatus, 'pending' | 'declined'>;
  /** What the live read of the request answers. */
  liveStatus?: JoinRequestStatus;
};

declare global {
  interface Window {
    uiContractOnboarding: OnboardingContract;
  }
}

// The switcher in the sidebar's contract mounts the join dialog too, and sets nothing.
window.uiContractOnboarding ??= { view: 'start' };

const REQUEST_ID = '30000000-0000-4000-8000-000000000001';
const PHASE_EVENT = 'ui-contract:onboarding-phase';
const SEGMENTS = {
  start: 'start',
  join: 'join-organization',
  create: 'create-organization',
  prestart: 'meine-aufgaben',
  'join-dialog': null,
};

/** The route below the onboarding layout, which only the real router knows. */
export const useSelectedLayoutSegment = (): string | null => SEGMENTS[window.uiContractOnboarding.view];

function ownRequest(status: JoinRequestStatus): OwnJoinRequest {
  return {
    id: REQUEST_ID,
    organizationId: '10000000-0000-4000-8000-000000000001',
    organizationName: window.uiContractOnboarding.organizationName ?? 'Muster Haustechnik GmbH',
    status,
  };
}

async function held(kind: string, input: unknown): Promise<string | null> {
  const refusal = await holdWrite(kind, input);
  if (refusal === 'thrown') throw new Error('Simulated onboarding connection failure.');
  return refusal;
}

/** The code the spec refused with, when it is one the real action can answer. */
function refusalOf<Code extends string>(codes: readonly Code[], refusal: string): Code {
  const code = codes.find((known) => known === refusal);
  if (code === undefined) throw new Error(`The action never answers ${refusal}.`);
  return code;
}

export const requestOrganizationJoin: typeof requestJoinAction = async (code) => {
  const refusal = await held('request', code);
  if (refusal === null) return { success: true, request: ownRequest('pending') };
  if (refusal === 'request_pending')
    return { success: false, error: 'request_pending', request: ownRequest('pending') };
  return {
    success: false,
    error: refusalOf(
      ['invalid_code', 'too_many_attempts', 'already_member', 'admin_mismatch', 'unexpected_error'],
      refusal,
    ),
  };
};

export async function withdrawOrganizationJoinRequest(requestId: string): Promise<ActionResult> {
  const refusal = await held('withdraw', requestId);
  return refusal === null ? { success: true } : { success: false, error: refusal };
}

export const createOrganization: typeof createOrganizationAction = async (name) => {
  const refusal = await held('create', name);
  if (refusal !== null) return { success: false, error: refusal };
  return { success: true, organizationId: '10000000-0000-4000-8000-000000000002' };
};

export const deleteAccount: typeof deleteAccountAction = async () => {
  const refusal = await held('delete', null);
  return refusal === null ? { success: true } : { success: false, error: refusal };
};

/** The browser client behind the live read of the person's own request. */
export function createSupabaseBrowserClient() {
  const answer = async () => ({
    data: { status: window.uiContractOnboarding.liveStatus ?? 'pending' },
    error: null,
  });
  return { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: answer }) }) }) };
}

function Screen(): React.JSX.Element {
  const { view, latest, phase } = window.uiContractOnboarding;
  if (phase === 'guard') return <GuardLoading />;
  const loading = phase === 'loading';
  if (view === 'start') return loading ? <OnboardingStartLoading /> : <OnboardingChoices />;
  if (view === 'create') return loading ? <CreateOrganizationLoading /> : <CreateOrganizationScreen />;
  if (view === 'prestart') return loading ? <PrestartTasksLoading /> : <PersonnelPrestartPage />;
  return loading ? (
    <JoinOrganizationLoading />
  ) : (
    <JoinOrganizationScreen request={latest ? ownRequest(latest) : null} />
  );
}

/** One screen in the layout's frame, in the phase the spec set. */
export function OnboardingContractFixture(): React.JSX.Element {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    window.addEventListener(PHASE_EVENT, redraw);
    return () => window.removeEventListener(PHASE_EVENT, redraw);
  }, []);
  if (window.uiContractOnboarding.view === 'join-dialog')
    return <JoinOrgDialog open={open} onOpenChange={setOpen} />;
  return (
    <BannerProvider>
      <StandaloneScreen>
        <Screen />
      </StandaloneScreen>
    </BannerProvider>
  );
}
