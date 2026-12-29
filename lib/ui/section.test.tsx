import { expect, test } from 'bun:test';
import { Plus } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Section } from '@/components/shared/section';

const heading = { title: 'Einsätze', count: '3 Einsätze', note: 'Alle Einsätze dieses Auftrags.' };
const link = { label: 'Kalender', icon: Plus, href: '/kalender' };

test('a section shows its count, its action and its note beside the title', () => {
  const html = renderToStaticMarkup(
    <Section {...heading} action={link} state={{ kind: 'ready', content: 'Inhalt' }} />,
  );
  // The title stays the heading's whole name: the count and the action stand beside it.
  expect(html).toMatch(/<h2[^>]*>Einsätze<\/h2>/);
  expect(html).toMatch(/<a[^>]*href="\/kalender"/);
  expect(html).not.toContain('bg-primary');
  const order = ['</h2>', '3 Einsätze', 'Kalender</a>', heading.note, 'Inhalt'].map((part) =>
    html.indexOf(part),
  );
  expect(order).not.toContain(-1);
  expect(order).toEqual(order.toSorted((a, b) => a - b));
});

test('while it loads, each part of the heading keeps its place and nothing can be pressed', () => {
  const html = renderToStaticMarkup(
    <Section {...heading} count={null} action={link} state={{ kind: 'loading' }} />,
  );
  expect(html).not.toMatch(/<(a|button)\b/);
  // The title, the count, the action, the note and one line of content, each skipped by assistive technology.
  expect(html.match(/data-slot="skeleton" aria-hidden="true"/g)).toHaveLength(5);
  expect(html).toContain('Kalender');
  expect(html).toContain(heading.note);
});

test('an action after guidance follows one note in reading order, including while loading', () => {
  const action = { ...link, afterNote: true, outline: true } as const;
  for (const state of [{ kind: 'ready', content: null }, { kind: 'loading' }] as const) {
    const html = renderToStaticMarkup(<Section {...heading} action={action} state={state} />);
    expect(html.split(heading.note)).toHaveLength(2);
    expect(html.split(link.label)).toHaveLength(2);
    expect(html).toMatch(/<\/h2>.*3 Einsätze.*Alle Einsätze dieses Auftrags\..*Kalender/);
    if (state.kind === 'loading') expect(html).not.toMatch(/<(a|button)\b/);
  }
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

test('an outlined action stands out without the filled button’s color, and can wait', () => {
  const action = { label: 'Schlussrechnung', icon: Plus, onClick: () => undefined, disabled: true };
  const markup = (outline?: true) =>
    renderToStaticMarkup(
      <Section
        {...heading}
        action={{ ...action, ...(outline && { outline }) }}
        state={{ kind: 'ready', content: null }}
      />,
    );
  expect(markup(true)).toContain('disabled=""');
  expect(markup(true)).not.toContain('bg-primary');
  expect(markup(true)).toMatch(/<button[^>]*[ "]border[ "]/);
  expect(markup()).not.toMatch(/<button[^>]*[ "]border[ "]/);
});
