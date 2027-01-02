export type FailureMode = 'returned' | 'thrown' | 'none';
import { createContext, useContext, useMemo } from 'react';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { holdWrite, unexpectedWrite } from './held-write-boundary';
import {
  deleteEntryBlockContract,
  reviewChangeRequestContract,
  reviewEntriesContract,
  saveEntryBlockContract,
} from './time-approval-boundaries';
import {
  createJobMaterialLineContract,
  recordJobMaterialUseContract,
  takeJobMaterialContract,
} from './material-boundaries';
import { CLOCK_USER_ID } from './clock-state-fixture';
import { CONTRACT_SUPABASE_URL } from './supabase-contract-env';
import { FIELD_SYNC_TODAY_PATH } from '@werkflow/contracts/today';
import type { InventoryLocation, InventoryLocationType } from '@/lib/inventory/types';
// Keep framework redirect/error classification real; only navigation and
// external services are substituted by this fixture.
export { unstable_rethrow } from 'next/dist/client/components/unstable-rethrow.browser';
export { redirect } from 'next/dist/client/components/redirect';
export type ServiceBoundaryState = {
  authFailure: FailureMode;
  paymentFailure: FailureMode;
  callbackFailure: boolean;
  navigation: string[];
  callbackCalls: number;
  createdLocations: string[];
};

declare global {
  interface Window {
    uiContractServices: ServiceBoundaryState;
  }
}

function initializeServiceBoundaries(): void {
  const browserFetch = window.fetch.bind(window);
  window.uiContractServices = {
    authFailure: 'returned',
    paymentFailure: 'thrown',
    callbackFailure: false,
    navigation: [],
    callbackCalls: 0,
    createdLocations: [],
  };
  window.fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
      if (
        window.handoverView &&
        typeof input === 'string' &&
        input.startsWith('/api/buchhaltung?stapel=') &&
        (init?.method ?? 'GET') === 'GET'
      )
        return browserFetch(input, init);
      if (
        window.uiContractFixture === 'incoming-invoices' &&
        input === '/api/eingangsrechnungen' &&
        init?.method === 'POST'
      )
        return browserFetch(input, init);
      // Billing contracts answer the real background reader at the HTTP boundary.
      if (
        (window.uiContractFixture.startsWith('maintenance-billing') ||
          window.uiContractFixture === 'maintenance-page') &&
        typeof input === 'string' &&
        input.startsWith('/api/background-read?') &&
        (init?.method ?? 'GET') === 'GET'
      ) {
        return browserFetch(input, init);
      }
      // The letterhead contract takes an uploaded file's bytes at Playwright's network boundary.
      if (
        window.uiContractFixture === 'company-letterhead' &&
        input === 'http://localhost/upload' &&
        init?.method === 'PUT'
      ) {
        return browserFetch(input, init);
      }
      // The clock contract intercepts this GET at Playwright's network boundary.
      if (
        window.uiContractFixture === 'customer' &&
        typeof input === 'string' &&
        input.startsWith('/api/customer-page?') &&
        (init?.method ?? 'GET') === 'GET'
      ) {
        return browserFetch(input, init);
      }
      // The read-cause contract records the counts GET and its headers at Playwright's network boundary.
      if (
        window.uiContractFixture === 'live-read-cause' &&
        input === '/api/attention-counts' &&
        (init?.method ?? 'GET') === 'GET'
      ) {
        return browserFetch(input, init);
      }
      if (
        (window.uiContractFixture === 'clock' ||
          window.uiContractFixture === 'clock-correction' ||
          window.uiContractFixture === 'clock-overview' ||
          window.uiContractFixture === 'lifecycle-field') &&
        typeof input === 'string' &&
        input.startsWith('/api/time-tracking-state?') &&
        (init?.method ?? 'GET') === 'GET'
      ) {
        return browserFetch(input, init);
      }
      // The clock contract answers the time outbox's sends at Playwright's network boundary.
      if (
        (window.uiContractFixture === 'clock' || window.uiContractFixture === 'clock-correction') &&
        input === '/api/field-sync/v1/operations' &&
        init?.method === 'POST'
      ) {
        return browserFetch(input, init);
      }
      // The start page refresh contract answers the day's GET at Playwright's network boundary.
      if (
        (window.uiContractFixture === 'today-refresh-switch' ||
          window.uiContractFixture === 'today-refresh-profile' ||
          window.uiContractFixture === 'today-refresh-fallback') &&
        typeof input === 'string' &&
        input.startsWith(`${FIELD_SYNC_TODAY_PATH}?`) &&
        (init?.method ?? 'GET') === 'GET'
      ) {
        return browserFetch(input, init);
      }
      // The auth URL contracts record every Auth request at Playwright's network boundary,
      // and „Eintrag Details“ reads the job it links to there.
      if (
        (window.uiContractFixture.startsWith('auth-url-') || window.uiContractFixture === 'entry-details') &&
        String(input instanceof Request ? input.url : input).startsWith(CONTRACT_SUPABASE_URL)
      ) {
        return browserFetch(input, init);
      }
      // The report draft contracts answer the sync handler at Playwright's network boundary.
      if (
        window.uiContractFixture === 'work-artifact-report' &&
        input === '/api/field-sync/v1/operations' &&
        init?.method === 'POST'
      ) {
        return browserFetch(input, init);
      }
      // The privacy page of the photo link asks for its business at Playwright's network boundary.
      if (window.uiContractFixture === 'customer-photos' && input === '/api/fotos/oeffnen')
        return browserFetch(input, init);
      // The report dialog's contract answers its storage PUTs at Playwright's network boundary.
      if (
        window.uiContractFixture === 'problem-report' &&
        init?.method === 'PUT' &&
        String(input instanceof Request ? input.url : input).startsWith('http://localhost/storage/')
      ) {
        return browserFetch(input, init);
      }
      if (
        window.uiContractFixture === 'automation-case' &&
        typeof input === 'string' &&
        input.startsWith('/api/automationen/') &&
        (init?.method ?? 'GET') === 'GET'
      )
        return browserFetch(input, init);
      // The company letterhead contract answers the Musterangebot at Playwright's network boundary.
      if (
        window.uiContractFixture === 'company-letterhead' &&
        input === '/api/musterangebot' &&
        (init?.method ?? 'GET') === 'GET'
      ) {
        return browserFetch(input, init);
      }
      // The offer contracts answer the preview PDF at Playwright's network boundary.
      if (
        (window.uiContractFixture === 'offers' || window.uiContractFixture === 'offer-list') &&
        typeof input === 'string' &&
        input.startsWith('/api/angebote/vorschau?') &&
        (init?.method ?? 'GET') === 'GET'
      ) {
        return browserFetch(input, init);
      }
      // The offline retry's contract answers its connection check at Playwright's network boundary.
      if (
        window.uiContractFixture === 'offline-retry' &&
        input === '/manifest.webmanifest' &&
        init?.method === 'HEAD'
      ) {
        return browserFetch(input, init);
      }
      if (input !== '/auth/callback') throw new Error('Unexpected request in isolated UI contracts.');
      window.uiContractServices.callbackCalls += 1;
      if (window.uiContractServices.callbackFailure)
        throw new Error('Simulated callback connection failure.');
      return new Response(null, { status: 200 });
    },
    {
      preconnect: () => {
        throw new Error('Network preconnect is forbidden in isolated UI contracts.');
      },
    },
  );
}

export async function createInventoryLocation(input: {
  name: string;
  description: string;
  locationType: InventoryLocationType;
}): Promise<{ success: true; location: InventoryLocation }> {
  window.uiContractServices.createdLocations.push(input.name);
  return {
    success: true,
    location: {
      id: 'contract-location',
      name: input.name,
      description: input.description,
      locationType: input.locationType,
      parentLocationId: null,
      sortOrder: 0,
      isActive: true,
    },
  };
}

export function createSupabaseBrowserClient() {
  return {
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null }) }) }) }),
    auth: {
      // The browser's session, as the time outbox reads it before a send or a sign-out question.
      getSession: async () => ({
        data: { session: { user: { id: CLOCK_USER_ID }, access_token: 'contract-access-token' } },
        error: null,
      }),
      signOut: async () => {
        const failure = window.uiContractServices.authFailure;
        if (failure === 'thrown') throw new Error('Simulated auth connection failure.');
        return {
          error: failure === 'returned' ? new Error('Simulated auth rejection.') : null,
        };
      },
    },
  };
}

export async function startOrganizationCheckout(): Promise<{ success: false; error: string }> {
  const failure = window.uiContractServices.paymentFailure;
  if (failure === 'thrown') throw new Error('Simulated payment connection failure.');
  return { success: false, error: 'checkout_failed' };
}

export async function startSubscriptionCheckout(): Promise<{ success: false; error: string }> {
  return startOrganizationCheckout();
}

export async function startFurtherOrganizationCheckout(): Promise<{ success: false; error: string }> {
  return startOrganizationCheckout();
}

export async function clearEmailChangeChallengeBeforeSignOut(): Promise<{
  success: true;
}> {
  return { success: true };
}
// The real action answers with the organizations it clocked out; the hook reads `success`.
export async function clockOutBeforeSignOut(): Promise<{ success: true; clockedOutOrgIds: string[] }> {
  return { success: true, clockedOutOrgIds: [] };
}

// `@/lib/time-tracking/{entry-block,entry-write,review}-actions`: the approval cards and the entry details dialog.
export const reviewEntries = reviewEntriesContract;
export const reviewChangeRequest = reviewChangeRequestContract;
export const deleteEntry = deleteEntryBlockContract;
export const saveEntryBlock = saveEntryBlockContract;
export const acknowledgeDispatch = unexpectedWrite;
export const challengeDispatch = unexpectedWrite;
export const addManualEntry = unexpectedWrite;

// Inventory actions: the job material section plans one line, takes for it and records a use; other writes fail closed.
export const createJobMaterialLine = createJobMaterialLineContract;
export const recordJobMaterialUse = recordJobMaterialUseContract;
export const createProjectMaterialLine = unexpectedWrite;
export const updateJobMaterialLine = unexpectedWrite;
export const deleteJobMaterialLine = unexpectedWrite;
export const takeJobMaterial = takeJobMaterialContract;
export const takeProjectMaterial = unexpectedWrite;
export const returnJobMaterial = unexpectedWrite;
export async function transferInventoryStock(input: unknown) {
  if (window.uiContractFixture !== 'inventory-employee-stock') return unexpectedWrite();
  const error = await holdWrite('transfer', input);
  return error ? { success: false, error } : { success: true };
}
/** A fixture with a history publishes the id of each visit here, as Next's `bfcacheId`. */
export const ContractVisit = createContext('_b_0_');

export function useRouter(): {
  replace: (path: string) => void;
  refresh: () => void;
  bfcacheId: string;
} {
  const bfcacheId = useContext(ContractVisit);
  // One object for a visit, as in Next: hooks take it as a dependency.
  return useMemo(
    () => ({
      bfcacheId,
      replace: (path: string) => window.uiContractServices.navigation.push(path),
      refresh: () => {
        window.uiContractServices.navigation.push('refresh');
        window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
      },
    }),
    [bfcacheId],
  );
}

/** A fixture that navigates publishes its path here, so hidden parts render with it too, as in Next. */
export const ContractPathname = createContext<string | null>(null);

export function usePathname(): string {
  return useContext(ContractPathname) ?? window.location.pathname;
}

export function useSearchParams(): URLSearchParams {
  return new URLSearchParams(
    typeof window !== 'undefined' && window.uiContractFixture === 'directory' ? window.location.search : '',
  );
}

initializeServiceBoundaries();
