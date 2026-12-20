'use client';

import { KiNotReleasedSkeleton, useKiReleased } from '@/components/loading-states/ki-release';
import { KiTimelineSkeleton } from '@/components/loading-states/ki-timeline-skeleton';
import { ChatComposer } from '@/components/shared/chat-composer';
import { useOrganization } from '@/components/organization/organization-context';
import { ChatStart, ChatStarters } from '@/components/shared/chat-message';
import { ChatPage } from '@/components/shared/chat-page';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { usualKiStarterLines } from '@/lib/ui/ki-starters';

export function KiPageSkeleton({ start = true }: { start?: boolean } = {}) {
  const released = useKiReleased();
  const { activeOrg } = useOrganization();
  if (!released)
    return (
      <ChatPage
        kind="notice"
        title={AI_PRODUCT_NAME}
        state={{ kind: 'loading', skeleton: <KiNotReleasedSkeleton /> }}
      />
    );
  return (
    <ChatPage
      kind="loading"
      title={AI_PRODUCT_NAME}
      start={start}
      conversation={{
        kind: 'loading',
        skeleton: start ? (
          <ChatStart kind="loading">
            {activeOrg && (
              <ChatStarters kind="loading" questionLines={usualKiStarterLines(activeOrg.role)} desktopOnly />
            )}
          </ChatStart>
        ) : (
          <KiTimelineSkeleton />
        ),
      }}
      composer={<ChatComposer kind="loading" />}
    />
  );
}
