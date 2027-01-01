import { expect, test } from 'bun:test';
import { Clock } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  ListDayLink,
  listDayLinkSkeleton,
  ListDaySummary,
  listDaySummarySkeleton,
} from '@/components/shared/list-day';
import { SideRow } from '@/components/shared/list-panes';

/** The classes of the one registered row, whose hover a placeholder shares with what it loads. */
function rowClasses(row: React.ReactNode) {
  const tags = renderToStaticMarkup(row).match(/<[^>]*data-slot="list-row"[^>]*>/g) ?? [];
  expect(tags).toHaveLength(1);
  return /class="([^"]*)"/
    .exec(tags[0] ?? '')?.[1]
    ?.split(' ')
    .toSorted();
}

test.each([
  {
    name: 'a task on Start',
    loaded: (
      <SideRow>
        <a href="/aufgaben">Aufgabe</a>
      </SideRow>
    ),
    loading: <SideRow skeleton>Aufgabe</SideRow>,
  },
  {
    name: 'the summary of Heute',
    loaded: (
      <ListDaySummary href="/zeiterfassung" testId="summary">
        Zeit
      </ListDaySummary>
    ),
    loading: listDaySummarySkeleton(),
  },
  {
    name: 'a link of Heute',
    loaded: <ListDayLink href="/zeiterfassung" testId="link" icon={Clock} label="Zeiten" />,
    loading: listDayLinkSkeleton(),
  },
])('$name and its placeholder are the same row, hover included', ({ loaded, loading }) => {
  const classes = rowClasses(loaded);
  expect(classes).toContain('hover:bg-hover');
  expect(rowClasses(loading)).toEqual(classes);
});
