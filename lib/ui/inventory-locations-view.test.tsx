import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { LocationsView } from '@/components/inventar/inventory-locations-view';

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
