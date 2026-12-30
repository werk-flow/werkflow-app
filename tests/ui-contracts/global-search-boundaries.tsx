import { useState, type ComponentProps } from 'react';

import { GlobalSearchDialog } from '@/components/search/global-search-dialog';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { GlobalSearchResult, SearchGroup, SearchSource } from '@/lib/search/global-search';
import { answerReads } from './background-read-boundaries';

const organizationId = '48700000-0000-4000-8000-000000000010';

/** The search dialog reads the active organization only. */
export function useOrganization(): {
  activeOrgId: string;
  activeOrg: { role: 'buero' };
} {
  return { activeOrgId: organizationId, activeOrg: { role: 'buero' } };
}

// `next/link`: the fixture page has no router, so a hit stays on the page.
export default function Link({ onClick, ...props }: ComponentProps<'a'> & { href: string }) {
  return (
    <a
      {...props}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
      }}
    />
  );
}

declare global {
  interface Window {
    /** Each `global-search` read the dialog made, in order. */
    uiContractSearchReads: Array<{ query: string; sources: string[] | null }>;
  }
}

function loaded(kind: SearchGroup['kind'], source: SearchSource, title: string, detail: string): SearchGroup {
  return {
    kind,
    source,
    status: 'loaded',
    hits: [{ id: `${kind}-1`, title, detail, href: `/${kind}/1` }],
    total: 1,
    moreHref: `/${kind}`,
  };
}

/**
 * „Lindenhof“ answers customers and fails the documents; the documents'
 * retry answers. „Leer“ fails the documents, whose retry finds nothing. „Störung“
 * fails the whole search. „Zwei“ fails customers and documents; each retry
 * answers its own source. „Therme“ answers a field worker's Anlagen: five of
 * seven, without a list to open. Anything else finds nothing.
 */
export function readGlobalSearchContract(input: unknown): GlobalSearchResult {
  const query = input && typeof input === 'object' && 'query' in input ? String(input.query) : '';
  // Every source the read names, recorded whole: a retry that re-read a
  // recovered source shows in the record and fails the spec's assertion.
  const sources =
    input && typeof input === 'object' && 'sources' in input && Array.isArray(input.sources)
      ? input.sources.map(String)
      : null;
  (window.uiContractSearchReads ??= []).push({ query, sources });
  if (query === 'Störung') return { success: false, error: 'load_failed' };
  // „Kupfer“ finds the KI fixture's second chat by a word deep in its answer.
  if (query === 'Kupfer')
    return {
      success: true,
      query,
      groups: [
        {
          kind: 'chats',
          source: 'chats',
          status: 'loaded',
          hits: [
            {
              id: '00000000-0000-4000-8000-0000000000c2',
              title: 'Entlüften',
              detail: '… Für den Lindenhof brauchst du 15er Kupfer.',
              href: '/ki?chat=00000000-0000-4000-8000-0000000000c2',
            },
          ],
          total: 1,
          moreHref: null,
        },
      ],
    };
  // „Speicher“ finds a chat beyond the history the KI fixture's page has read.
  if (query === 'Speicher')
    return {
      success: true,
      query,
      groups: [
        {
          kind: 'chats',
          source: 'chats',
          status: 'loaded',
          hits: [
            {
              id: '00000000-0000-4000-8000-0000000000c9',
              title: 'Speicher spülen',
              detail: 'Wann spülen wir den Speicher im Lindenhof?',
              href: '/ki?chat=00000000-0000-4000-8000-0000000000c9',
            },
          ],
          total: 1,
          moreHref: null,
        },
      ],
    };
  if (query === 'Zwei') {
    const kunden = loaded('kunden', 'kunden', 'Hausverwaltung Lindenhof GmbH', 'K-1001 · 0711 12345');
    const dokumente = loaded(
      'dokumente',
      'dokumente',
      'Wartungsvertrag Lindenhof',
      'Nummer im Altsystem 4711',
    );
    // A retry answers each source it names.
    if (sources)
      return {
        success: true,
        query,
        groups: [
          ...(sources.includes('kunden') ? [kunden] : []),
          ...(sources.includes('dokumente') ? [dokumente] : []),
        ],
      };
    return {
      success: true,
      query,
      groups: [
        { kind: 'kunden', source: 'kunden', status: 'failed' },
        { kind: 'dokumente', source: 'dokumente', status: 'failed' },
      ],
    };
  }
  if (query === 'Leer')
    return sources?.includes('dokumente')
      ? {
          success: true,
          query,
          groups: [
            {
              kind: 'dokumente',
              source: 'dokumente',
              status: 'loaded',
              hits: [],
              total: 0,
              moreHref: '/dokumente',
            },
          ],
        }
      : {
          success: true,
          query,
          groups: [
            { kind: 'kunden', source: 'kunden', status: 'loaded', hits: [], total: 0, moreHref: '/kunden' },
            { kind: 'dokumente', source: 'dokumente', status: 'failed' },
          ],
        };
  if (query === 'Therme')
    return {
      success: true,
      query,
      groups: [
        loaded('auftraege', 'auftraege', 'Wartung Gastherme', 'A-1001 · Hausverwaltung Lindenhof GmbH'),
        {
          kind: 'anlagen',
          source: 'anlagen',
          status: 'loaded',
          hits: [1, 2, 3, 4, 5].map((n) => ({
            id: `anlage-${n}`,
            title: `Gastherme ${n}`,
            detail: `ANL-2026-000${n} · Auftrag A-1001`,
            href: `/auftraege/A-1001#anlage-${n}`,
          })),
          total: 7,
          moreHref: null,
        },
      ],
    };
  if (query !== 'Lindenhof') return { success: true, query, groups: [] };
  if (sources?.includes('dokumente'))
    return {
      success: true,
      query,
      groups: [loaded('dokumente', 'dokumente', 'Wartungsvertrag Lindenhof', 'Nummer im Altsystem 4711')],
    };
  return {
    success: true,
    query,
    groups: [
      loaded('kunden', 'kunden', 'Hausverwaltung Lindenhof GmbH', 'K-1001 · 0711 12345'),
      { kind: 'dokumente', source: 'dokumente', status: 'failed' },
    ],
  };
}

export function GlobalSearchContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  window.uiContractSearchReads ??= [];
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <Button onClick={() => setOpen(true)}>Suche öffnen</Button>
        <GlobalSearchDialog open={open} onOpenChange={setOpen} />
      </main>
    </BannerProvider>
  );
}

answerReads({
  'global-search': (input) => readGlobalSearchContract(input),
});
