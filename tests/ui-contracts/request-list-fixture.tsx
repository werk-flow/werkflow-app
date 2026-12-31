import { AnfragenContent } from '@/components/anfragen/anfragen-content';
import { RequestFactsCard } from '@/components/anfragen/request-facts-card';
import { parseRequestListQuery, type RequestStatusFilter } from '@/lib/requests/list-page';
import type { ClientRequest } from '@/lib/requests/types';
import { useSearchParams } from './list-navigation-service-boundaries';
import { contractRequest } from './contract-request';

// The first open request's promised callback had passed when the page was
// read; the second one's passes at noon, with no database event.
const REQUESTS = [
  {
    ...contractRequest('contract-request-open', 'Heizung fällt aus', 'offen', {
      dueAt: '2026-10-01T10:00:00.000Z',
      overdue: true,
    }),
    assigneeName: 'Erika Musterfrau',
  },
  contractRequest('contract-request-due', 'Wartung bestätigen', 'offen', {
    dueAt: '2026-10-01T12:00:00.000Z',
    overdue: false,
  }),
  contractRequest('contract-request-closed', 'Rückruf zur Abrechnung', 'geschlossen'),
];

const NEWER_REQUEST = contractRequest('contract-request-newer', 'Therme tropft', 'offen');

const STATUSES_BY_FILTER: Record<RequestStatusFilter, readonly ClientRequest['status'][]> = {
  aktiv: ['offen', 'in_klaerung'],
  umgewandelt: ['umgewandelt'],
  geschlossen: ['geschlossen'],
  alle: ['offen', 'in_klaerung', 'umgewandelt', 'geschlossen'],
};

/** The server page for the committed URL: status scope and search apply before the list renders. `neu` is a refresh after another manager's request, `ohne` one after a request left the list, `fehler` one that failed. */
export function RequestListHost(): React.JSX.Element {
  const searchParams = useSearchParams();
  const query = parseRequestListQuery(Object.fromEntries(searchParams.entries()));
  const search = query.search.toLocaleLowerCase('de');
  const entries = [...(searchParams.has('neu') ? [NEWER_REQUEST] : []), ...REQUESTS].filter(
    (entry) =>
      !searchParams.getAll('ohne').includes(entry.request.id) &&
      STATUSES_BY_FILTER[query.status].includes(entry.request.status) &&
      entry.request.summary.toLocaleLowerCase('de').includes(search),
  );
  const due = REQUESTS[1];
  return (
    <>
      {searchParams.has('fehler') ? (
        <AnfragenContent activeOrgId="contract-organization" query={query} failed />
      ) : (
        <AnfragenContent
          activeOrgId="contract-organization"
          query={query}
          entries={entries}
          total={entries.length}
          hasAnyRequest
        />
      )}
      {due && (
        <section aria-label="Anfragedetails">
          <RequestFactsCard
            request={due.request}
            assigneeName="Erika Musterfrau"
            callbackOverdue={due.callbackOverdue}
            equipment={null}
            billingParties={{ hasClient: false, versions: [], site: null, accessContacts: [] }}
            isEditable={false}
          />
        </section>
      )}
    </>
  );
}
