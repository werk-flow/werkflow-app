import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { holdWrite } from './held-write-boundary';

declare global {
  interface Window {
    closedMonthId: string;
  }
}
export async function readMonthPartners({ clientIds }: { clientIds: string[] }) {
  const missing = clientIds.length === 2;
  const rows = clientIds.map((client_id, i) => ({
    client_id,
    name: missing
      ? i
        ? 'Familie Cramer'
        : 'Bäckerei Möhring'
      : 'Wohnungsbaugenossenschaft Neuhausen und Umgebung eG',
    documents: missing ? 0 : 3,
    proposed_number: missing ? String(10185 + i) : null,
    account: missing
      ? null
      : {
          account_number: window.monthView === 'reversal' ? '100025' : '10007',
          version: 2,
          holder_kind: 'company',
          name: null,
          first_name: null,
          street: 'Uferweg 4',
          address_addition: '',
          postal_code: '24103',
          city: 'Kiel',
          country_code: 'DE',
          vat_id: 'DE123456789',
        },
  }));
  return {
    success: true,
    rows,
    length: window.monthView === 'number' || window.monthView === 'reversal' ? 5 : 4,
  };
}
export async function saveMonthNumbers(input: unknown) {
  const error = await holdWrite('numbers', input);
  return error ? { success: false, error, taken: ['10186', '10187'] } : { success: true };
}
export async function closeAccountingMonth(input: { month: string }) {
  const error = await holdWrite('close', input);
  if (error && error !== 'update_failed') window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  if (error) return { success: false, error };
  window.closedMonthId = 'new-export';
  window.monthView = 'list';
  return { success: true, month: input.month, export_id: window.closedMonthId };
}
