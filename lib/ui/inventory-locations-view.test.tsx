import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { LocationsView } from '@/components/inventar/inventory-locations-view';
import type { InventoryLocation } from '@/lib/inventory/types';
import { inertRouter } from '@/lib/testing/inert-router';

test('the first Lager shows while it is created, in place of the offer to create one', () => {
  const view = (pendingDraft: Parameters<typeof LocationsView>[0]['pendingDraft']) =>
    renderToStaticMarkup(
      <LocationsView
        locations={[]}
        transferLocations={[]}
        items={[]}
        itemCounts={{}}
        pendingDraft={pendingDraft}
        onCreate={() => undefined}
      />,
    );
  expect(view(null)).toContain('Erstes Lager anlegen');
  const pending = view({ confirmedId: null, name: 'Servicefahrzeug', locationType: 'vehicle' });
  expect(pending).toContain('aria-label="Lager wird angelegt"');
  expect(pending).not.toContain('Erstes Lager anlegen');
});

const vehicle: InventoryLocation = {
  id: 'vehicle',
  parentLocationId: null,
  name: 'Servicefahrzeug',
  description: null,
  locationType: 'vehicle',
  sortOrder: 0,
  isActive: true,
};

test('a created Lager stands once as soon as the list holds it, while its draft is still there', () => {
  const html = renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <LocationsView
        locations={[vehicle]}
        transferLocations={[]}
        items={[]}
        itemCounts={{}}
        pendingDraft={{ confirmedId: vehicle.id, name: vehicle.name, locationType: 'vehicle' }}
        onCreate={() => undefined}
      />
    </AppRouterContext.Provider>,
  );
  expect(html).toContain('Servicefahrzeug');
  expect(html).not.toContain('aria-label="Lager wird angelegt"');
});
