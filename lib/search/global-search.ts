import type { ActionResult } from '@/lib/action-result';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { jobListHref } from '@/lib/jobs/list-page';

/**
 * The header search (docs/features/customers-and-crm.md, "Search"). Each
 * source is one domain's own list reader; one read can fill several groups.
 */
export const SEARCH_SOURCES = [
  'kunden',
  'auftraege',
  'anfragen',
  'anlagen',
  'dokumente',
  'wartungsvertraege',
  'chats',
] as const;
export type SearchSource = (typeof SEARCH_SOURCES)[number];

export type SearchGroupKind =
  | 'kunden'
  | 'einsatzorte'
  | 'ansprechpartner'
  | 'auftraege'
  | 'anfragen'
  | 'anlagen'
  | 'dokumente'
  | 'wartungsvertraege'
  | 'chats';

export const SEARCH_GROUP_LABELS: Record<SearchGroupKind, string> = {
  kunden: 'Kunden',
  einsatzorte: 'Einsatzorte',
  ansprechpartner: 'Ansprechpartner',
  auftraege: 'Aufträge und Projekte',
  anfragen: 'Anfragen',
  anlagen: 'Anlagen',
  dokumente: 'Dokumente',
  wartungsvertraege: 'Wartungsverträge',
  chats: `Chats mit ${AI_PRODUCT_NAME}`,
};

/** The hits shown per group; „Alle anzeigen“ opens the domain's list with the query. */
export const GLOBAL_SEARCH_LIMIT = 5;
/** A shorter query reads nothing: every list would match. */
export const GLOBAL_SEARCH_MIN_LENGTH = 2;
/** The input of the `global-search` background read (`./global-search-input`). */
export type GlobalSearchInput = {
  organizationId: string;
  query: string;
  sources?: SearchSource[] | undefined;
};

export type SearchHit = { id: string; title: string; detail: string | null; href: string };

export type SearchGroup =
  | {
      kind: SearchGroupKind;
      source: SearchSource;
      status: 'loaded';
      hits: SearchHit[];
      /** Every match of the domain list, or null when the reader does not count this kind. */
      total: number | null;
      /** The domain list with the query; null when the role has no such list. */
      moreHref: string | null;
    }
  | { kind: SearchGroupKind; source: SearchSource; status: 'failed' };

/** The groups of the query they answer, so a retry of one source reads the same query. */
export type GlobalSearchResult = ActionResult<{ query: string; groups: SearchGroup[] }>;

/**
 * The sources a role searches. Admin and Büro search every domain; an
 * employee only the jobs and projects the job list shows them and the
 * Anlagen of their assigned jobs. Never Mitarbeiter, time, absences,
 * sickness, qualifications, prices or costs. Every role searches its own
 * chats with WerkFlow KI, where the organization has it switched on.
 */
export function searchSourcesFor(isManagerOrAbove: boolean): readonly SearchSource[] {
  return isManagerOrAbove ? SEARCH_SOURCES : ['auftraege', 'anlagen', 'chats'];
}

export const SEARCH_SOURCE_GROUPS: Record<SearchSource, readonly SearchGroupKind[]> = {
  kunden: ['kunden', 'einsatzorte', 'ansprechpartner'],
  auftraege: ['auftraege'],
  anfragen: ['anfragen'],
  anlagen: ['anlagen'],
  dokumente: ['dokumente'],
  wartungsvertraege: ['wartungsvertraege'],
  chats: ['chats'],
};

/** The list a group's „Alle anzeigen“ opens, filtered by the query; null for the chats, which have none. */
export function searchListHref(source: SearchSource, query: string): string | null {
  const q = encodeURIComponent(query);
  switch (source) {
    case 'kunden':
      return `/kunden?q=${q}`;
    case 'auftraege':
      return jobListHref({
        active: { search: query },
        parked: { search: query },
        archived: { search: query, open: true },
      });
    case 'anfragen':
      return `/anfragen?status=alle&q=${q}`;
    case 'anlagen':
      return `/service/anlagen?q=${q}`;
    case 'wartungsvertraege':
      return `/service/wartung?q=${q}`;
    case 'dokumente':
      return `/dokumente?view=all&q=${q}`;
    case 'chats':
      return null;
  }
}

/** Joins the present parts of a hit's second line. */
export function hitDetail(parts: ReadonlyArray<string | null | undefined>): string | null {
  const present = parts.filter((part): part is string => Boolean(part?.trim()));
  return present.length > 0 ? present.join(' · ') : null;
}
