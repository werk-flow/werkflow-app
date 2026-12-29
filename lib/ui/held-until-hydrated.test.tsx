import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { HeldUntilHydrated } from '@/components/auftraege/job-detail/held-until-hydrated';
import { ServerHtmlUntilLoaded } from '@/components/auftraege/job-detail/server-html-until-loaded';

test('the server sends the office job page with its controls held until their code has arrived', () => {
  const html = renderToStaticMarkup(
    <HeldUntilHydrated>
      <input aria-label="Neuen Schritt eingeben" />
    </HeldUntilHydrated>,
  );
  expect(html).toMatch(/^<fieldset[^>]* disabled=""[^>]*><input/);
});

test('the server sends the whole page inside the wrapper the hydrating client leaves untouched', () => {
  const html = renderToStaticMarkup(
    <ServerHtmlUntilLoaded load={() => Promise.resolve()}>
      <h1>Auftrag</h1>
    </ServerHtmlUntilLoaded>,
  );
  expect(html).toBe('<div class="contents"><h1>Auftrag</h1></div>');
});
