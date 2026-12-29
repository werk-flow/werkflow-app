import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { HeldUntilHydrated } from '@/components/auftraege/job-detail/held-until-hydrated';

test('the server sends the office job page with its controls held until their code has arrived', () => {
  const html = renderToStaticMarkup(
    <HeldUntilHydrated>
      <input aria-label="Neuen Schritt eingeben" />
    </HeldUntilHydrated>,
  );
  expect(html).toMatch(/^<fieldset[^>]* disabled=""[^>]*><input/);
});
