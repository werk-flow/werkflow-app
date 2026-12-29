import type { Database, Tables } from '@werkflow/database-types';

type Progress = Database['public']['Views']['photo_case_progress']['Row'] & {
  client_requests: Pick<Tables<'client_requests'>, 'caller_phone'> | null;
};

/** A stored case of „Fotos vor der Fahrt“ whose link was only sent; `times` moves it to a later stage. */
export const photoCaseRow = (
  id: string,
  organizationId: string,
  times: Record<string, string> = {},
): Tables<'photo_cases'> => ({
  id,
  attempt_key: id,
  created_by: null,
  organization_id: organizationId,
  customer_name: `Kundin ${id.slice(-1)}`,
  customer_phone: null,
  created_at: `2026-12-01T08:00:0${id.slice(-1)}.000Z`,
  updated_at: '2026-12-01T08:00:00.000Z',
  link_issued_at: '2026-12-01T08:00:00.000Z',
  link_opened_at: null,
  photos_at: null,
  checked_at: null,
  received_at: null,
  request_id: null,
  topic: null,
  answers: null,
  asked_again: [],
  ...times,
});

/** Where a stored case stands, as the view gives it. `changes` are what an open request and the Anfrage decide. */
export const photoCaseProgressRow = (
  row: Tables<'photo_cases'>,
  changes: Partial<Progress> = {},
): Progress => ({
  id: row.id,
  organization_id: row.organization_id,
  customer_name: row.customer_name,
  customer_phone: row.customer_phone,
  topic: row.topic,
  request_id: row.request_id,
  request_open: null,
  open_round_id: null,
  sent_at: row.received_at,
  started_at: row.created_at,
  link_issued_at: row.link_issued_at,
  link_opened_at: row.link_opened_at,
  photos_at: row.photos_at,
  checked_at: row.checked_at,
  received_at: row.received_at,
  client_requests: null,
  ...changes,
});
