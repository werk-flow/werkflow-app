import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ArrowRight, Pencil } from 'lucide-react';
import { RecordPage } from '@/components/shared/record-page';

const frame = { number: 'AN-1', back: { href: '/anfragen', label: 'Anfragen' } };
const section = { title: 'Details', state: { kind: 'loading' } } as const;
const action = { label: 'Bearbeiten', icon: Pencil, onClick: () => undefined };

test('a record reserves its filled action for the next step', () => {
  const ready = renderToStaticMarkup(
    <RecordPage
      {...frame}
      state={{
        kind: 'ready',
        title: 'Rückruf',
        badges: <span>Offen</span>,
        action,
        main: section,
        facts: section,
        next: {
          title: 'Termin vereinbaren',
          action: { ...action, label: 'Planen', icon: ArrowRight },
          secondary: [action],
        },
      }}
    />,
  );
  const loading = renderToStaticMarkup(
    <RecordPage
      {...frame}
      state={{ kind: 'loading', main: section, facts: section, next: { label: 'Planen' } }}
    />,
  );
  for (const page of [ready, loading]) {
    expect(page).toContain('data-pattern="record-page"');
    expect(Array.from(page.matchAll(/data-pattern-region="([^"]+)"/g), (match) => match[1])).toEqual([
      'header',
      'main',
      'next',
      'heading',
      'content',
      'facts',
      'heading',
      'content',
    ]);
  }
  expect(loading).not.toContain('<button');
  expect(ready.match(/\bbg-primary\b(?= )/g)).toHaveLength(1);
  expect(ready.indexOf('bg-primary ')).toBeGreaterThan(ready.indexOf('data-pattern-region="next"'));
});

test('missing and failed reads keep the way back and the next step', () => {
  const empty = renderToStaticMarkup(
    <RecordPage
      {...frame}
      state={{
        kind: 'empty',
        empty: {
          title: 'Keine Anfrage',
          reason: 'Die Anfrage wurde entfernt.',
          nextStep: 'Gehe zurück zur Liste.',
        },
      }}
    />,
  );
  const failed = renderToStaticMarkup(
    <RecordPage
      {...frame}
      state={{ kind: 'failed', message: 'Lesen fehlgeschlagen', retry: () => undefined }}
    />,
  );
  for (const page of [empty, failed]) expect(page).toContain('href="/anfragen"');
  expect(empty).toContain('Gehe zurück zur Liste.');
  expect(failed).toContain('Erneut versuchen');
});
