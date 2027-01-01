import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { inertRouter } from '@/lib/testing/inert-router';
import { ListFigures } from '@/components/shared/list-figures';
import { ListRange } from '@/components/shared/list-pagination';
import { ListResultRow } from '@/components/shared/list-rows';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { Button } from '@/components/ui/button';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import type { ReactElement } from 'react';
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ListPage, ListPageContent, ListPageRows } from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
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

test('a route skeleton keeps both action slots and the dimensions of the loading page', () => {
  const page = { title: 'Kunden', summary: null, children: 'Inhalt' };
  const primary = { label: 'Kunde hinzufügen', docked: true };
  const loading = renderToStaticMarkup(<ListPage {...page} primary={{ ...primary, kind: 'loading' }} />);
  const skeleton = renderToStaticMarkup(<ListPageSkeleton {...page} primary={primary} />);
  expect(skeleton.match(/<svg /g)).toHaveLength(2);
  expect(skeleton).toBe(loading.replace(/<svg .*?<\/svg>/g, '<svg aria-hidden="true"></svg>'));
});

test('several things to create share one trigger per screen size, and none where nothing is created', () => {
  const page = { title: 'Dokumente', children: 'Inhalt' };
  const menu = (menu: (trigger: ReactElement) => ReactElement | null) =>
    renderToStaticMarkup(
      <ListPage {...page} primary={{ label: 'Erstellen', kind: 'menu', disabled: false, menu }} />,
    );
  const shown = menu((trigger) => <div data-menu="">{trigger}</div>);
  expect(shown.match(/data-menu=""/g)).toHaveLength(2);
  expect(shown.match(/<button/g)).toHaveLength(2);
  // The phone's empty action bar hides itself, and the results keep their place in the page.
  const hidden = menu(() => null);
  expect(hidden).not.toContain('<button');
  expect(hidden).toContain('empty:hidden');
  // The loading page stands the same way.
  const primary = { label: 'Erstellen', kind: 'menu', disabled: true, menu: () => null } as const;
  expect(renderToStaticMarkup(<ListPageSkeleton {...page} primary={primary} />)).toBe(hidden);
});

test('views with an address are links in the strip, and a search can wait for Enter', () => {
  const links = [
    { href: '/dokumente?view=folders', label: 'Dokumente', active: true },
    { href: '/dokumente?view=all', label: 'Alle Dateien', active: false },
  ];
  const search = { label: 'Suche', placeholder: 'Suchen…', value: '', onChange: () => undefined };
  const html = renderToStaticMarkup(
    <ListPageContent
      tabs={{ label: 'Ansicht', links }}
      search={{ ...search, onSubmit: () => undefined }}
      results={{ kind: 'ready', content: null }}
    />,
  );
  expect(html).toContain('<nav aria-label="Ansicht">');
  expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  expect(html).toMatch(/<a [^>]*href="\/dokumente\?view=all"/);
  expect(html).toContain('<form');
  const loading = renderToStaticMarkup(
    <ListPageContent tabs={{ label: 'Ansicht', links, loading: true }} results={{ kind: 'loading' }} />,
  );
  expect(loading).toContain('Alle Dateien');
  expect(loading).not.toContain('<a ');
});

test('a phone refresh without a summary leaves no loading signal', () => {
  const html = renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <ListPage title="Aufgaben" phoneRefresh={{}}>
        Bereit
      </ListPage>
    </AppRouterContext.Provider>,
  );
  expect(html).toContain('Aktualisieren');
  expect(html).not.toContain('data-slot="skeleton"');
});

test('an area, a primary link and a refresh without a search each have one place, and a search keeps its own refresh', () => {
  const render = (content: ReactElement) =>
    renderToStaticMarkup(
      <AppRouterContext.Provider value={inertRouter}>{content}</AppRouterContext.Provider>,
    );
  const refresh = { label: 'Meldungen aktualisieren' };
  const results = { kind: 'ready', content: 'Aktuell' } as const;
  const html = render(
    <ListPage
      eyebrow="WerkFlow Support"
      title="Meldungen"
      primary={{ kind: 'link', label: 'Meldung aufnehmen', href: '/support/aufnehmen', docked: true }}
    >
      <ListPageContent refresh={refresh} results={results} />
    </ListPage>,
  );
  expect(html).toMatch(/WerkFlow Support<\/p>.*<h1[^>]*>Meldungen/);
  // The header's link and the phone's link under the list; a breakpoint shows one of them.
  expect(html.match(/<a [^>]*href="\/support\/aufnehmen"/g)).toHaveLength(2);
  expect(html.match(/aria-label="Meldungen aktualisieren"/g)).toHaveLength(1);

  const loading = render(<ListPageContent refresh={{ ...refresh, loading: true }} results={results} />);
  expect(loading).not.toContain('<button');
  expect(loading.match(/data-slot="skeleton"/g)).toHaveLength(1);

  const search = { label: 'Suche', placeholder: 'Suchen…', refresh: 'Liste aktualisieren' };
  const searchable = { search: { ...search, value: '', onChange: () => undefined }, results };
  expect(render(<ListPageContent {...searchable} refresh={refresh} />)).toBe(
    render(<ListPageContent {...searchable} />),
  );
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
    expect(loading.includes('Weiter')).toBe(total > 1);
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

test('a summary can keep the unfiltered context and exact matching range above a single results region', () => {
  const html = renderToStaticMarkup(
    <ListPage
      title="Aufgaben"
      nav={<nav>Bereich</nav>}
      summary={
        <>
          60 Aufgaben · <ListRange total={7} />
        </>
      }
    >
      <ListPageContent
        results={{ kind: 'ready', content: 'Aktuell' }}
        sections={<section>Archiv</section>}
        search={{ label: 'Suche', placeholder: 'Suchen…', value: '', onChange: () => undefined }}
        pagination={{ total: 7, page: 1, label: 'Aufgaben', onPageChange: () => undefined }}
      />
    </ListPage>,
  );
  expect(html).toContain('Bereich');
  expect(html).toContain('60 Aufgaben');
  expect(html.match(/1–7 von 7/g)).toHaveLength(1);
  expect(html.match(/data-pattern-region="results"/g)).toHaveLength(1);
  expect(html).toContain('Archiv');
  expect(html).not.toContain('Weiter');
  expect(html).not.toContain('Aktualisieren');
});

test('phone links never contain the disclosure, trailing action or extra content', () => {
  const html = renderToStaticMarkup(
    <ListPageRows composed>
      <ListResultRow
        title="Leitung prüfen"
        link={{ href: '/aufgaben' }}
        leading={<Button>Aufklappen</Button>}
        actions={<Button>Erledigen</Button>}
      >
        <Button>Standorte</Button>
      </ListResultRow>
      <ListResultRow title="Neue Nachricht" pending>
        Ausführliche Meldung
      </ListResultRow>
    </ListPageRows>,
  );
  expect(html.match(/<a .*?<\/a>/g)).toHaveLength(1);
  expect(html).toMatch(/Aufklappen.*<a .*Leitung prüfen.*<\/a>.*Erledigen.*Standorte/);
  expect(html).toContain('data-unconfirmed');
  expect(html).toContain('Ausführliche Meldung');
});

test('a draft and its confirmed phone row both keep the title on one line', () => {
  const title = 'Wohnungsbaugenossenschaft Neckartal eG';
  const draft = renderToStaticMarkup(<ListResultRow title={title} pending />);
  const confirmed = renderToStaticMarkup(<ListResultRow title={title} link={{ href: '/kunden/1' }} />);
  const titleClass = (html: string) => html.match(/<span class="([^"]+)">Wohnungsbau/)?.[1];
  expect(titleClass(draft)).toContain('truncate');
  expect(titleClass(draft)).toBe(titleClass(confirmed));
  expect(draft).not.toContain('<a ');
});

test('grouped headings announce only the active sort and selected wins over open', () => {
  const columns = [
    {
      id: 'record',
      header: 'Aufgabe',
      sort: [
        { column: 'name', label: 'Name' },
        { column: 'number', label: 'Nummer' },
      ],
    },
    { id: 'hours', header: 'Stunden', sort: [{ column: 'hours', label: 'Stunden' }] },
  ];
  const html = renderToStaticMarkup(
    <Table list>
      <ColumnsTableHeader
        columns={columns}
        sort={{ currentColumn: 'number', currentDirection: 'desc', onSort: () => undefined }}
      />
      <TableBody>
        <TableRow open selected>
          <TableCell>1</TableCell>
        </TableRow>
      </TableBody>
    </Table>,
  );
  expect(html.match(/<button /g)).toHaveLength(3);
  expect(html.match(/<svg /g)).toHaveLength(1);
  expect(Array.from(html.matchAll(/aria-sort="([^"]+)"/g), (match) => match[1])).toEqual([
    'descending',
    'none',
  ]);
  expect(html.match(/aria-description=/g)).toHaveLength(1);
  expect(html).toMatch(/<button [^>]*aria-description="Absteigend sortiert"[^>]*>Nummer/);
  expect(html).toContain('data-state="selected"');
});

test('unavailable figures have no controls and a passive detail stays beside its value', () => {
  expect(renderToStaticMarkup(<ListFigures items={[]} />)).toBe('');
  const figures = [
    { label: 'Heute', value: 0, detail: 'von 3' },
    { label: 'Offen', value: 3, action: { label: 'Ansehen', href: '/aufgaben' } },
  ];
  const html = renderToStaticMarkup(<ListFigures items={figures} />);
  expect(html).toContain('von 3');
  expect(html.match(/<a /g)).toHaveLength(1);
  expect(html).not.toContain('<button');
  expect(renderToStaticMarkup(<ListFigures items={figures} loading />)).not.toContain('href=');
});

test('a list checkbox reflects the mixed state even before its first change', () => {
  const html = renderToStaticMarkup(
    <ListCheckbox defaultChecked="indeterminate" aria-label="Alle auswählen" />,
  );
  expect(html).toContain('aria-checked="mixed"');
  expect(html).toContain('lucide-minus');
});
