// Isolated page of one request: its reads answer from window state, a refresh
// reads them again, and every write waits at the write gate. The answer `lost`
// drops the response as a broken connection does: the write may have landed.
import { useEffect, useState } from 'react';

import { RequestDetailContent, type RequestDetailRead } from '@/components/anfragen/request-detail-content';
import type { RealtimeTable } from '@/components/realtime/realtime-provider';
import { BannerProvider } from '@/components/ui/banner';
import type {
  CallerMatchList,
  ClientRequestResult,
  ConvertRequestResult,
  ConvertRequestToOfferResult,
  RequestCloseReason,
} from '@/lib/requests/types';
import type { ServiceCaseCreateInput, ServiceCaseMutationResult } from '@/lib/service-cases/types';
import { contractRequest } from './contract-request';
import { holdWrite, unexpectedWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { readEntityOptionContract } from './option-service-boundaries';

type RequestReadAnswer =
  | 'photo-case'
  | 'case-without-photos'
  | 'caller'
  | 'known-caller'
  | 'changed-caller'
  | 'customer'
  | 'failed'
  | 'regions-failed';

declare global {
  interface Window {
    /** What the page's next read answers. */
    uiContractRequestRead: RequestReadAnswer;
    /** Set before the project target opens: its number suggestion then waits for `uiContractSuggestProjectNumber`. */
    uiContractHoldProjectNumber?: boolean;
    uiContractSuggestProjectNumber?: (projectNumber: string) => void;
  }
}

const REQUEST_ID = 'contract-request';
const ADDRESS = 'Lindenweg 4, 34260 Kaufungen';

const KNOWN_CALLER: CallerMatchList = {
  matches: [{ clientId: 'contract-client', clientName: 'Familie Imhof', matchedOn: ['phone'] }],
  moreMatches: false,
};

/** Another caller stands on the request now, and the search for matching customers failed. */
const CHANGED_CALLER = { callerName: 'Bernd Beispiel', callerPhone: '030 555 0199' };

function readRequest(): RequestDetailRead {
  const answer = window.uiContractRequestRead;
  if (answer === 'failed') return { requestId: REQUEST_ID, failure: { number: null } };
  const { request } = contractRequest(REQUEST_ID, 'Heizung fällt aus', 'offen');
  const matched = answer === 'customer';
  const regionsFailed = answer === 'regions-failed';
  const changed = answer === 'changed-caller';
  return {
    requestId: REQUEST_ID,
    data: {
      request: {
        ...request,
        requestNumber: 'ANF-2026-0007',
        callerPhone: '0561 555 0134',
        callerAddress: ADDRESS,
        ...(changed && CHANGED_CALLER),
        details: answer === 'case-without-photos' ? null : 'Seit heute früh kein warmes Wasser.',
        clientId: matched ? 'contract-client' : null,
        siteId: matched ? 'contract-site' : null,
      },
      clientName: matched ? 'Familie Imhof' : null,
      siteLabel: matched ? `Wohnhaus · ${ADDRESS}` : null,
      siteAddress: matched ? ADDRESS : null,
      contactLabel: null,
      contactPhone: null,
      assigneeName: 'Erika Musterfrau',
      callbackOverdue: false,
      equipment: null,
      work: null,
      photoCase:
        answer === 'photo-case' || answer === 'case-without-photos'
          ? { id: 'contract-case', hasPhotos: answer === 'photo-case' }
          : null,
      documents: regionsFailed ? null : [],
      callerMatches:
        regionsFailed || changed
          ? null
          : answer === 'known-caller'
            ? KNOWN_CALLER
            : { matches: [], moreMatches: false },
      billingParties: { hasClient: matched, versions: [], site: null, accessContacts: [] },
      events: regionsFailed
        ? null
        : [
            {
              id: 'contract-event',
              eventType: 'created',
              createdAt: '2026-10-01T08:00:00.000Z',
              actorName: 'Erika Musterfrau',
              viaAi: false,
            },
          ],
      assignees: [],
    },
  };
}

/** What the request's dialogs read: the next job number, and no other choices. */
export function readRequestFormContract(kind: string, input: unknown): unknown {
  if (kind === 'next-job-number') return { success: true, jobNumber: 'A-2026-0101' };
  if (kind === 'next-project-number' && window.uiContractHoldProjectNumber)
    return new Promise((resolve) => {
      window.uiContractSuggestProjectNumber = (projectNumber) => resolve({ success: true, projectNumber });
    });
  if (kind === 'next-project-number') return { success: true, projectNumber: 'P-2026-0101' };
  if (kind === 'client-relations') return { success: true, sites: [], contacts: [] };
  if (kind === 'service-client-option')
    return {
      success: true,
      client: {
        id: 'contract-client',
        name: 'Familie Imhof',
        sites: [{ id: 'contract-site', name: 'Wohnhaus', address: ADDRESS, isActive: true, equipment: [] }],
        contacts: [],
      },
    };
  if (kind === 'entity-options') return readEntityOptionContract(input);
  if (kind === 'published-work-templates') return { success: true, templates: [] };
  throw new Error(`Unexpected read in the request fixture: ${kind}`);
}

async function answerOf(kind: string, input: unknown): Promise<string | null> {
  const refusal = await holdWrite(kind, input);
  if (refusal === 'lost') throw new Error('The response was lost.');
  return refusal;
}

async function changedRequest(kind: string, input: unknown): Promise<ClientRequestResult> {
  const error = await answerOf(kind, input);
  if (error !== null) return { success: false, error };
  return { success: true, request: contractRequest(REQUEST_ID, 'Heizung fällt aus', 'offen').request };
}

export function updateClientRequest(requestId: string, input: object): Promise<ClientRequestResult> {
  return changedRequest('updateClientRequest', { requestId, ...input });
}

export function reopenClientRequest(requestId: string): Promise<ClientRequestResult> {
  return changedRequest('reopenClientRequest', { requestId });
}

export function closeClientRequest(
  requestId: string,
  input: { reason: RequestCloseReason; note?: string },
): Promise<ClientRequestResult> {
  return changedRequest('closeClientRequest', { requestId, ...input });
}

export function promoteCallerToClient(
  requestId: string,
  input: object,
  attemptKey: string,
): Promise<ClientRequestResult> {
  return changedRequest('promoteCallerToClient', { requestId, ...input, attemptKey });
}

export async function convertRequestToJob(
  requestId: string,
  input: object,
  attemptKey: string,
): Promise<ConvertRequestResult> {
  const error = await answerOf('convertRequestToJob', { requestId, ...input, attemptKey });
  if (error !== null) return { success: false, error };
  return { success: true, target: 'job', jobId: 'contract-job', jobNumber: 'A-2026-0101' };
}

export async function convertRequestToProject(
  requestId: string,
  input: object,
  attemptKey: string,
): Promise<ConvertRequestResult> {
  const error = await answerOf('convertRequestToProject', { requestId, ...input, attemptKey });
  if (error !== null) return { success: false, error };
  return { success: true, target: 'project', projectId: 'contract-project', projectNumber: 'P-2026-0101' };
}

/** The contract converts into a job or a project; an offer shares their key and dialog. */
export async function convertRequestToOffer(): Promise<ConvertRequestToOfferResult> {
  return unexpectedWrite();
}

/** The contract never confirms a case: it judges what a retry sends. */
export async function createServiceCase(input: ServiceCaseCreateInput): Promise<ServiceCaseMutationResult> {
  const error = await answerOf('createServiceCase', input);
  return { success: false, error: error ?? 'unexpected_error' };
}

/** No contract follows a link of this page; a refresh reads the request again. */
export function useRouter(): { push: (path: string) => void; refresh: () => void } {
  return {
    push: () => undefined,
    refresh: () => window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT)),
  };
}

/** Another session's write: the live hook reads the page again for the tables it names. */
export function useRealtimeRouterRefresh({ tables }: { tables: readonly RealtimeTable[] }): void {
  useEffect(() => {
    const read = (event: Event): void => {
      if (event instanceof CustomEvent && tables.some((table) => table === event.detail))
        window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
    };
    window.addEventListener('ui-contract:realtime', read);
    return () => window.removeEventListener('ui-contract:realtime', read);
  }, [tables]);
}

/** The documents region has its own contracts; this one asks only whether its actions are in reach. */
export function ContextualDocumentsSection(): React.JSX.Element {
  return (
    <>
      <p>Noch keine Dokumente oder Bilder</p>
      <button type="button">Hochladen</button>
    </>
  );
}

export function RequestRecordContractFixture(): React.JSX.Element {
  const [read, setRead] = useState(readRequest);
  useEffect(() => {
    const reread = (): void => setRead(readRequest());
    window.addEventListener(ROUTE_REFRESH_EVENT, reread);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, reread);
  }, []);
  return (
    <BannerProvider>
      <main>
        <RequestDetailContent read={read} />
      </main>
    </BannerProvider>
  );
}
