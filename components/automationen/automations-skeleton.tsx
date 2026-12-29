'use client';

import { ListPageContent } from '@/components/shared/list-page';
import { ListPageSkeleton, UnreleasedPageSkeleton } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Section } from '@/components/shared/section';
import { useShownServerNavEntries } from '@/components/sidebar/server-nav-entry';
import { NEW_PHOTO_LINK, PhotoCaseFigures } from './automations-frame';

const choosesNothing = () => undefined;

/**
 * The page while it loads. The layout's sidebar entry carries the release (`lib/photo-cases/release-gate.ts`):
 * without it the page is not found, so nothing here names the feature.
 */
export function AutomationsPageSkeleton() {
  const released = useShownServerNavEntries().some((entry) => entry.href === '/automationen');
  if (!released) return <UnreleasedPageSkeleton />;
  return (
    <ListPageSkeleton title="Automationen" primary={NEW_PHOTO_LINK} summary={null}>
      <ListPageContent
        figures={<PhotoCaseFigures counts={null} selected="gesendet" onSelect={choosesNothing} />}
        results={{
          kind: 'ready',
          content: (
            <Section
              title="Link gesendet"
              count={null}
              state={{
                kind: 'loading',
                skeleton: (
                  <div className="divide-y">
                    {[1, 2, 3].map((row) => (
                      <ListResultSkeleton key={row} meta="Handynummer und Datum" />
                    ))}
                  </div>
                ),
              }}
            />
          ),
        }}
      />
    </ListPageSkeleton>
  );
}
