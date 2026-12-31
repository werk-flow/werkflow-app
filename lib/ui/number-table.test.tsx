import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { KennzahlenPageSkeleton } from '@/components/loading-states/kennzahlen-page-skeleton';
import { NumberTable } from '@/components/shared/number-table';

const periods = ['c', 'b', 'a'].map((id, index) => ({
  id,
  title: `KW ${10 - index}`,
  range: `0${index + 1}.03.–0${index + 2}.03.`,
  running: index === 0,
}));
const groups = ['Erste', 'Zweite'].map((title) => ({
  id: title,
  title,
  hint: `Hinweis ${title}`,
  rows: [
    {
      id: 'anteil',
      label: 'Anteil',
      cells: [{ value: '75 %', detail: '1234 von 1645' }, { value: '–' }, { value: '0' }],
    },
    {
      id: 'summe',
      label: 'Zusammen',
      total: true,
      cells: [{ value: '7' }, { value: '8' }, { value: '9' }],
    },
  ],
}));

const render = (loading = false) =>
  renderToStaticMarkup(
    <NumberTable label="Zahlen" rowHeader="Kennzahl" periods={periods} groups={groups} loading={loading} />,
  );
const count = (html: string, part: string) => html.split(part).length - 1;
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
/** The phone's panels, and the table that takes their place from the tablet width on. */
function layouts(html: string) {
  const [panels = '', table = ''] = html.split('<div class="hidden md:block">');
  return { panels, table };
}

test('the phone shows every period with every number and its counts, in the order of the columns', () => {
  const { panels } = layouts(render());
  expect(count(panels, 'data-slot="list-row"')).toBe(3);
  const [, current = '', earlier = '', first = ''] = panels.split('data-slot="list-row"');
  expect(words(current)).toContain('KW 10 01.03.–02.03. Bis jetzt');
  expect(words(current)).toContain('Anteil 75 % 1234 von 1645 Zusammen 7');
  expect(words(earlier)).toContain('Anteil – Zusammen 8');
  expect(words(first)).toContain('Anteil 0 Zusammen 9');
  expect(panels).not.toContain('truncate');
});

test('only the running period says so, and the phone explains each group once', () => {
  const { panels, table } = layouts(render());
  expect(count(panels, 'Bis jetzt')).toBe(1);
  expect(count(table, 'bis jetzt')).toBe(1);
  for (const { hint } of groups) {
    expect(count(panels, hint)).toBe(1);
    expect(count(table, hint)).toBe(1);
  }
});

test('the table is a named keyboard region with a header for each column, row and group', () => {
  const { table } = layouts(render());
  expect(table).toMatch(/role="region"[^>]*tabindex="0"[^>]*aria-label="Zahlen"/i);
  expect(count(table, 'scope="rowgroup"')).toBe(2);
  expect(count(table, 'scope="row"')).toBe(4);
  expect(count(table, '<td')).toBe(12);
});

test('while it loads, every text is an unseen bar and the frame stays', () => {
  const { panels, table } = layouts(render(true));
  expect(count(table, '<tr')).toBe(count(layouts(render()).table, '<tr'));
  expect(count(table, '<td')).toBe(12);
  expect(count(panels, 'data-slot="list-row"')).toBe(2);
  // Without the bars only the fixed header of the label column is left to read.
  const seen = new HTMLRewriter()
    .on('[data-slot="skeleton"]', { element: (bar) => void bar.remove() })
    .transform(render(true));
  expect(words(seen)).toBe('Kennzahl');
});

test('the page keeps its title and scope while the twelve weeks load', () => {
  const html = renderToStaticMarkup(<KennzahlenPageSkeleton />);
  expect(html).toContain('Wochenzahlen</h1>');
  expect(html).toContain('Die Zahlen der ganzen Firma aus den letzten 12 Wochen');
  expect(count(layouts(html).table, 'KW ')).toBe(12);
});
