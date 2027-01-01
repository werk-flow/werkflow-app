// Component contract: a failed region names what failed, says what still works and offers
// „Erneut versuchen“. The `@ts-expect-error` lines fail `typecheck` the day the type accepts a
// failure without a name, or one that neither retries nor says what to do.
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { SectionError } from '@/components/ui/section-error';

const retry = (): void => undefined;
const text = (html: string): string[] =>
  html
    .replace(/<svg[\s\S]*?<\/svg>/g, '')
    .split(/<[^>]+>/)
    .filter(Boolean);

test('the type requires a name and a way on', () => {
  const refused = [
    // @ts-expect-error: no name
    <SectionError key="name" onRetry={retry} />,
    // @ts-expect-error: neither a retry nor a word on what to do
    <SectionError key="way" title="Die Termine konnten nicht geladen werden" />,
  ];
  expect(refused).toHaveLength(2);
});

test('a title alone says that the rest works', () => {
  const html = renderToStaticMarkup(
    <SectionError title="Die Termine konnten nicht geladen werden" onRetry={retry} />,
  );
  expect(text(html)).toEqual([
    'Die Termine konnten nicht geladen werden',
    'Alles andere kannst du weiter nutzen.',
    'Erneut versuchen',
  ]);
});

test('a message with its own second sentence says that one instead', () => {
  const message = 'Das Tagesziel fehlt. Die Uhr läuft weiter.';
  const html = renderToStaticMarkup(<SectionError failure={{ message, retry, retrying: false }} />);
  expect(text(html)).toEqual(['Das Tagesziel fehlt', 'Die Uhr läuft weiter.', 'Erneut versuchen']);
});

test('a running retry keeps its name and is busy', () => {
  const html = renderToStaticMarkup(
    <SectionError failure={{ message: 'Der Verlauf fehlt.', retry, retrying: true }} />,
  );
  expect(html).toMatch(/<button[^>]*aria-busy="true"/);
  expect(html).toContain('Erneut versuchen');
});

test('a region that has to be put right first lists what is missing and offers no retry', () => {
  const html = renderToStaticMarkup(
    <SectionError title="Die Rechnung lässt sich noch nicht ausstellen">
      Die Steuernummer fehlt.
    </SectionError>,
  );
  expect(html).not.toContain('<button');
});
