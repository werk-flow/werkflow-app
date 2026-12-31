import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { StaleRegion } from '@/components/shared/stale-region';

const region = (stale: boolean, children: React.ReactNode, notice?: null) => (
  <StaleRegion stale={stale} onRetry={async () => {}} {...(notice === null && { notice })}>
    {children}
  </StaleRegion>
);
const fades = (markup: string) => markup.split('opacity-60').length - 1;

test('an outdated region inside an outdated page fades once and stays inert', () => {
  const nested = renderToStaticMarkup(region(true, region(true, 'Arbeitsstand', null)));
  expect(fades(nested)).toBe(1);
  expect(nested.split('inert=').length - 1).toBe(2);
});

test('an outdated region on a current page fades by itself', () => {
  expect(fades(renderToStaticMarkup(region(false, region(true, 'Arbeitsstand'))))).toBe(1);
});
