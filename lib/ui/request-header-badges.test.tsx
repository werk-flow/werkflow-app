import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { RequestHeaderBadges } from '@/components/anfragen/request-badges';

test('an urgent request keeps its warning in the header while it is being clarified', () => {
  const header = renderToStaticMarkup(<RequestHeaderBadges status="in_klaerung" urgency="hoch" />);
  expect(header).toContain('In Klärung');
  expect(header).toContain('Hoch');
});

for (const status of ['umgewandelt', 'hinzugefuegt', 'geschlossen'] as const) {
  test(`an urgent request keeps its warning in the header after ${status}`, () => {
    const header = renderToStaticMarkup(<RequestHeaderBadges status={status} urgency="hoch" />);
    expect(header).toContain('Hoch');
  });
}
