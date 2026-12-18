import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { Section } from '@/components/shared/section';
import { PageTabs } from '@/components/ui/page-tabs';

const items = [
  { value: 'all', label: 'Alle' },
  { value: 'open', label: 'Offen', count: 0 },
];

test('the list keeps the header summary, search and strip while loading', () => {
  const html = renderToStaticMarkup(
    <ListPage summary={null} title="Anfragen" primary={{ kind: 'loading', label: 'Anfrage erfassen' }}>
      <ListPageContent
        tabs={{ label: 'Status', items, loading: true }}
        search={{ label: 'Suche', placeholder: 'Suchen…', refresh: 'Aktualisieren', loading: true }}
        results={{ kind: 'loading' }}
      />
    </ListPage>,
  );
  const roots = Array.from(html.matchAll(/data-pattern="([^"]+)"/g), (match) => match[1]);
  const regions = Array.from(html.matchAll(/data-pattern-region="([^"]+)"/g), (match) => match[1]);
  expect(roots).toEqual(['list-page', 'page-tabs', 'section']);
  expect(regions).toEqual(['header', 'primary', 'tools', 'tabs', 'strip', 'results', 'content', 'primary']);
  expect(html).not.toContain('<button');
  expect(html).toContain('Offen');
});

test('only multiple pages need a pager, including while loading and after a stale page link', () => {
  const props = { total: 1, page: 1, label: 'Anfragen', onPageChange: () => undefined };
  const pager = 'data-pattern-region="pagination"';
  for (const total of [1, 51]) {
    const ready = renderToStaticMarkup(
      <ListPageContent results={{ kind: 'ready', content: null }} pagination={{ ...props, total }} />,
    );
    const loading = renderToStaticMarkup(
      <ListPageContent results={{ kind: 'loading' }} pagination={{ loading: true, total }} />,
    );
    expect(ready.includes(pager)).toBe(total > 1);
    expect(loading.includes(pager)).toBe(total > 1);
  }
  expect(
    renderToStaticMarkup(
      <ListPageContent results={{ kind: 'ready', content: null }} pagination={{ ...props, page: 2 }} />,
    ),
  ).toContain('Zurück');
});

test('a panel keeps the strip and exposes the empty reason, a filter never points to a missing panel', () => {
  const tabs = { label: 'Status', items, value: 'open', onChange: () => undefined };
  const empty = renderToStaticMarkup(
    <PageTabs
      {...tabs}
      panel={{
        kind: 'empty',
        empty: { title: 'Keine Treffer', reason: 'Kein Eintrag passt.', onReset: () => undefined },
      }}
    />,
  );
  expect(empty).toContain('data-pattern-region="panel"');
  expect(empty).toContain('Kein Eintrag passt.');
  expect(empty).toContain('Filter zurücksetzen');
  expect(empty).toContain('aria-controls=');
  expect(renderToStaticMarkup(<PageTabs {...tabs} />)).not.toContain('aria-controls=');
});

test('a failed section keeps its title and offers a retry instead of an empty state', () => {
  const html = renderToStaticMarkup(
    <Section
      title="Dokumente"
      state={{ kind: 'failed', message: 'Die Dokumente fehlen.', retry: () => undefined }}
    />,
  );
  expect(html).toContain('Dokumente</h2>');
  expect(html).toContain('Erneut versuchen');
  expect(html).not.toContain('data-slot="empty-state"');
});
