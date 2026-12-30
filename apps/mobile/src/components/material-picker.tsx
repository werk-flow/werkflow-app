import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { RetryBanner } from '@/components/retry-banner';
import { PickRow } from '@/components/ui/list-row';
import { Heading, Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { useArticleSearch } from '@/components/use-articles';
import { picksOf, type ArticlePick } from '@/material/choices';
import type { MaterialLine } from '@/material/lines';
import {
  ACTIONS,
  articleFacts,
  MORE_FOUND,
  NOTHING_FOUND,
  NOTHING_RECENT,
  SEARCH,
  SEARCH_EXAMPLE,
  SEARCH_FAILED,
  SEARCH_NEEDS_SIGNAL,
  SEARCHING,
} from '@/material-messages';
import { retryRecent, useMaterial } from '@/session/phone-session';

/** The article of a take: from the job, from what the person used lately, or with signal from the catalog. */
export function MaterialPicker({
  lines,
  offline,
  onPick,
}: {
  lines: readonly MaterialLine[];
  offline: boolean;
  onPick: (pick: ArticlePick) => void;
}) {
  const [query, setQuery] = useState('');
  const { recent, recentFailed } = useMaterial();
  const { found, more, failed, searching, retry } = useArticleSearch(query, offline);
  const picks = picksOf(lines, recent?.articles ?? [], found, query);
  return (
    <View style={styles.picker}>
      <Heading size="page">{ACTIONS.take.title}</Heading>
      <TextField label={SEARCH} kind="search" optional placeholder={SEARCH_EXAMPLE} onChange={setQuery} />
      {offline ? (
        <Text size="hint" tone="quiet">
          {SEARCH_NEEDS_SIGNAL}
        </Text>
      ) : null}
      {failed ? <RetryBanner tone="error" message={SEARCH_FAILED} retry={async () => retry()} /> : null}
      {recentFailed && !query.trim() ? (
        <RetryBanner tone="error" message={SEARCH_FAILED} retry={retryRecent} />
      ) : null}
      <View style={styles.wholeWidth}>
        {picks.map((pick) => (
          <PickRow
            key={pick.article.itemId}
            label={pick.article.name}
            details={pick.known ? articleFacts(pick.known) : []}
            // As on the web: what lies in no Lager cannot be taken. Without its stock the server decides.
            available={!pick.known || pick.known.stockByLocation.some((stock) => stock.quantityOnHand > 0)}
            onPress={() => onPick(pick)}
          />
        ))}
      </View>
      {searching ? (
        <Text tone="quiet">{SEARCHING}</Text>
      ) : picks.length === 0 && !failed && (!recentFailed || query.trim()) ? (
        <Text tone="quiet">{query.trim() ? NOTHING_FOUND : NOTHING_RECENT}</Text>
      ) : null}
      {more ? (
        <Text size="hint" tone="quiet">
          {MORE_FOUND}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { gap: 16 },
  // A row that takes a tap spans the screen, over the page's edges.
  wholeWidth: { marginHorizontal: -16 },
});
