import { parseListPage } from '@/lib/ui/list-pagination';

export const incomingStates = ['to_check', 'disputed', 'approved', 'rejected'] as const;
export type IncomingState = (typeof incomingStates)[number];
export const incomingLabels = {
  to_check: 'Zu prüfen',
  disputed: 'Strittig',
  approved: 'Freigegeben',
  rejected: 'Abgelehnt',
  credit_expected: 'Gutschrift erwartet',
  all: 'Alle',
};
export type IncomingQuery = { status: keyof typeof incomingLabels; search: string; page: number };

export function incomingQuery({
  status,
  q,
  page,
}: Record<string, string | string[] | undefined>): IncomingQuery {
  return {
    status:
      status === 'all' || status === 'credit_expected'
        ? status
        : (incomingStates.find((state) => state === status) ?? 'to_check'),
    search: typeof q === 'string' ? q.slice(0, 250) : '',
    page: parseListPage(typeof page === 'string' ? page : undefined),
  };
}

export function incomingRecordHref(id: string): string {
  return `/rechnungen/eingang/${id}`;
}
