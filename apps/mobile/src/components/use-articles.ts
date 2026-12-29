import { useEffect, useState } from 'react';
import type { Article } from '@/material/articles';
import type { BookedArticle } from '@/material/lines';
import type { SearchResult } from '@/material/material';
import { articleWithStock, searchArticles } from '@/session/phone-session';

/** As on the web: a shorter text searches nothing, and typing on waits for its end. */
const SHORTEST_SEARCH = 2;
const TYPING_ENDS_AFTER_MS = 300;

/** Searches the catalog for `query` once the person stops typing. `retry` asks again for the same text. */
export function useArticleSearch(query: string, offline: boolean) {
  const [tries, setTries] = useState(0);
  const text = query.trim();
  const wanted = !offline && text.length >= SHORTEST_SEARCH ? text : null;
  const [answer, setAnswer] = useState<{ asked: string; tries: number; result: SearchResult } | null>(null);
  useEffect(() => {
    if (wanted === null) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      void searchArticles(wanted).then((result) => current && setAnswer({ asked: wanted, tries, result }));
    }, TYPING_ENDS_AFTER_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [wanted, tries]);
  const settled = answer !== null && answer.asked === wanted && answer.tries === tries;
  const result = settled ? answer.result : null;
  return {
    found: result !== null && typeof result !== 'string' ? result.articles : [],
    more: result !== null && typeof result !== 'string' && result.more,
    failed: typeof result === 'string',
    searching: wanted !== null && !settled,
    retry: () => setTries((count) => count + 1),
  };
}

/** The stock of `article` as the server has it now, and before its answer as the phone last saw it. */
export function useStock(article: BookedArticle, known: Article | null, offline: boolean) {
  const { itemId, name, unit } = article;
  const [tries, setTries] = useState(0);
  const [answer, setAnswer] = useState<{ article: Article | null | 'failed'; tries: number } | null>(null);
  useEffect(() => {
    if (offline) return undefined;
    let current = true;
    void articleWithStock({ itemId, name, unit }).then(
      (found) => current && setAnswer({ article: found, tries }),
    );
    return () => void (current = false);
  }, [itemId, name, unit, offline, tries]);
  const result = answer?.tries === tries ? answer.article : undefined;
  return {
    article: result === 'failed' ? known : (result ?? known),
    asking: !offline && result === undefined,
    failed: !offline && result === 'failed',
    retry: () => setTries((count) => count + 1),
  };
}
