'use client';

import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Section } from '@/components/shared/section';
import { Skeleton } from '@/components/ui/skeleton';
import { useShownServerNavEntries } from '@/components/sidebar/server-nav-entry';
import { NEW_PHOTO_LINK, PhotoCasesFrame } from './automations-frame';
import { StageChart } from './stage-chart';

const choosesNothing = () => undefined;

/**
 * The page while it loads. The layout's sidebar entry carries the release (`lib/photo-cases/release-gate.ts`):
 * without it the page is not found, so nothing here names the feature.
 */
export function AutomationsPageSkeleton() {
  const released = useShownServerNavEntries().some((entry) => entry.href === '/automationen');
  if (!released)
    return (
      <PageShell>
        <PageBody>
          <Skeleton className="h-64 w-full" />
        </PageBody>
      </PageShell>
    );
  return (
    <ListPageSkeleton title="Automationen" primary={NEW_PHOTO_LINK} summary={null}>
      <PhotoCasesFrame
        chart={<StageChart counts={null} selected="gesendet" onSelect={choosesNothing} />}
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
                      <ListResultSkeleton key={row} subtitle="Handynummer" meta="Angelegt am" />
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
