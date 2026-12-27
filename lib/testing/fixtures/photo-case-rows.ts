import type { Tables } from '@werkflow/database-types';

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
