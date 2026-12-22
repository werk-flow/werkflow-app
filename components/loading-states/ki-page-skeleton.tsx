'use client';

import { KiNotReleasedSkeleton, useKiReleased } from '@/components/loading-states/ki-release';
import { KiTimelineSkeleton } from '@/components/loading-states/ki-timeline-skeleton';
import { KiComposerPlaceholder } from '@/components/loading-states/ki-composer-placeholder';
import { useOrganization } from '@/components/organization/organization-context';
import { ChatSearchButton } from '@/components/search/global-search-button';
import { ChatStart, ChatStarters } from '@/components/shared/chat-message';
import { ChatPage } from '@/components/shared/chat-page';
import { KiDisclaimer } from '@/components/ki-composer-parts';
import { useUserProfile } from '@/components/user/user-profile-context';
import { useMountedWallClockTick } from '@/hooks/use-wall-clock-tick';
import { AI_MEMORY_PAGE_TITLE, AI_PRODUCT_NAME } from '@/lib/ai/name';
import { greeting } from '@/lib/ui/greeting';
import { KI_LEAD } from '@/lib/ui/ki-notes';
import { usualKiStarterLines } from '@/lib/ui/ki-starters';

/**
 * The KI page while its reads run. Everything that needs no read stands as the page draws it: the search,
 * „Neuer Chat“, the memory link, the greeting with the name the shell holds, the lead, the composer and
 * the line under it. Only the chats and the start's questions wait for their reads, as placeholders.
 */
export function KiPageSkeleton({ start = true }: { start?: boolean } = {}) {
  const released = useKiReleased();
  const { activeOrg } = useOrganization();
  const { profile } = useUserProfile();
  // A hydrating page has no clock of its own yet; a client navigation reads it in its first render.
  const now = useMountedWallClockTick(60_000);
  if (!released)
    return (
      <ChatPage
        kind="notice"
        title={AI_PRODUCT_NAME}
        state={{ kind: 'loading', skeleton: <KiNotReleasedSkeleton /> }}
      />
    );
  const starters = activeOrg && (
    <ChatStarters kind="loading" questionLines={usualKiStarterLines(activeOrg.role)} />
  );
  return (
    <ChatPage
      kind="loading"
      title={AI_PRODUCT_NAME}
      start={start}
      memory={{ href: '/ki/gedaechtnis', label: AI_MEMORY_PAGE_TITLE }}
      search={<ChatSearchButton />}
      newChat="/ki"
      disclaimer={activeOrg && <KiDisclaimer role={activeOrg.role} />}
      conversation={{
        kind: 'loading',
        skeleton: !start ? (
          <KiTimelineSkeleton />
        ) : (
          // Before hydration the hour is unknown: only the greeting holds its place.
          <ChatStart
            title={now === null ? null : greeting(new Date(now), profile?.firstName ?? null)}
            lead={KI_LEAD}
          >
            {starters}
          </ChatStart>
        ),
      }}
      composer={<KiComposerPlaceholder open={!start} />}
    />
  );
}
