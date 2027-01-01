import { expect, test } from 'bun:test';
import { Plus } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Section } from '@/components/shared/section';

const heading = { title: 'Einsätze', count: '3 Einsätze', note: 'Alle Einsätze dieses Auftrags.' };
const link = { label: 'Kalender', icon: Plus, href: '/kalender' };

test('a section shows its count, its action, its note and its content', () => {
  const html = renderToStaticMarkup(
    <Section {...heading} action={link} state={{ kind: 'ready', content: 'Inhalt' }} />,
  );
  // The title stays the heading's whole name: the count and the action stand beside it.
  expect(html).toMatch(/<h2[^>]*>Einsätze<\/h2>/);
  expect(html).toMatch(/<a[^>]*href="\/kalender"/);
  for (const part of ['3 Einsätze', 'Kalender</a>', heading.note, 'Inhalt']) expect(html).toContain(part);
});

test('while it loads, nothing can be pressed', () => {
  const html = renderToStaticMarkup(
    <Section {...heading} count={null} action={link} state={{ kind: 'loading' }} />,
  );
  expect(html).not.toMatch(/<(a|button)\b/);
});

test('a failed region keeps its heading and action', () => {
  const html = renderToStaticMarkup(
    <Section
      {...heading}
      action={link}
      state={{ kind: 'failed', message: 'Die Einsätze konnten nicht geladen werden', retry: () => undefined }}
    />,
  );
  expect(html).toContain('</h2>');
  expect(html).toContain('href="/kalender"');
  expect(html).toContain('role="alert"');
});

test('an action can say more than its label and shows that it runs', () => {
  const action = {
    label: 'Hinzufügen',
    icon: Plus,
    name: 'Hinzufügen in Lager Nord',
    onClick: () => undefined,
    pending: true,
  };
  const html = renderToStaticMarkup(
    <Section {...heading} action={action} state={{ kind: 'ready', content: null }} />,
  );
  expect(html).toContain('aria-label="Hinzufügen in Lager Nord"');
  expect(html).toContain('aria-busy="true"');
});

test('an outlined action can wait', () => {
  const action = {
    label: 'Schlussrechnung',
    icon: Plus,
    onClick: () => undefined,
    outline: true,
    disabled: true,
  } as const;
  const html = renderToStaticMarkup(
    <Section {...heading} action={action} state={{ kind: 'ready', content: null }} />,
  );
  expect(html).toContain('disabled=""');
});
