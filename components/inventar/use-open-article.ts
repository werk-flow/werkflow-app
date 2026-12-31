'use client';

import { useState } from 'react';

import { useClientRead } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import type { ArticleTermsPage } from '@/lib/inventory/article-price-terms';
import type { InventoryOverview } from '@/lib/inventory/types';

const FAILED_TERMS: ArticleTermsPage = { status: 'failed' };

/**
 * The article of the open dialog with its suppliers and prices. A refresh can
 * drop it from the page, for example when its supplier number no longer matches
 * the search: the article then stays, and every refresh reads its terms by id.
 */
export function useOpenArticle(
  { items, articleTerms, page }: InventoryOverview,
  itemId: string,
  dialogOpen: boolean,
) {
  const listed = page.ids.includes(itemId) ? items.find((item) => item.id === itemId) : undefined;
  const [shown, setShown] = useState({
    article: listed,
    terms: articleTerms,
    page: articleTerms,
    refreshes: 0,
  });
  // Adjusted during render, never in an effect: the page's values win whenever it lists the article.
  if (shown.page !== articleTerms || (listed && shown.article !== listed)) {
    setShown({
      article: listed ?? shown.article,
      terms: listed ? articleTerms : shown.terms,
      page: articleTerms,
      refreshes: shown.refreshes + 1,
    });
  }
  const unlisted = !listed && shown.article?.id === itemId;
  const read = useClientRead({
    read: (signal) => readInBackground('article-terms', { itemId }, signal),
    deps: [itemId, shown.refreshes],
    enabled: dialogOpen && unlisted,
    failureMessage: 'Die Lieferanten und Preise des Artikels konnten nicht geladen werden.',
  });
  // A failure stays until a read answers: the terms from before it may show a removed supplier.
  const readTerms = read.failure ? FAILED_TERMS : read.data?.terms;
  if (unlisted && readTerms && readTerms !== shown.terms) setShown({ ...shown, terms: readTerms });
  return {
    article: shown.article?.id === itemId ? shown.article : null,
    terms: shown.terms,
  };
}
