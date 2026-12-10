import { acceptanceSet, type SetCapture } from '../acceptance-sets';

// werk-flow/werkflow-planning#827. The synthetic layout customer and issued invoice cover these dialogs.
// Employees have no customer or invoice route. Boundary tests prove their denial.
const screen = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

function deliveryCaptures(role: 'admin' | 'buero'): SetCapture[] {
  return [
    {
      id: `${role}-create-empty`,
      role,
      route: '/kunden',
      ...screen,
      view: { kind: 'dialog', opener: 'customers.create' },
    },
    {
      id: `${role}-edit`,
      role,
      route: '/kunden',
      ...screen,
      view: { kind: 'dialog', opener: 'customers.edit' },
    },
    {
      id: `${role}-email`,
      role,
      route: '/rechnungen/[invoiceId]',
      ...screen,
      view: { kind: 'dialog', opener: 'commercial.invoice-send' },
    },
    {
      id: `${role}-manual`,
      role,
      route: '/rechnungen/[invoiceId]',
      ...screen,
      view: { kind: 'dialog', opener: 'commercial.invoice-sent-manually' },
    },
  ];
}

acceptanceSet({
  id: 'customer-invoice-delivery-2026-12-05',
  captures: [...deliveryCaptures('admin'), ...deliveryCaptures('buero')],
  standalone: [],
});
