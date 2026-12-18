'use client';

import { KiNotReleasedSkeleton, useKiReleased } from '@/components/loading-states/ki-release';
import { KiTimelineSkeleton } from '@/components/loading-states/ki-timeline-skeleton';
import { ChatComposer } from '@/components/shared/chat-composer';
import { ChatStart } from '@/components/shared/chat-message';
import { ChatPage } from '@/components/shared/chat-page';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';

export function KiPageSkeleton({ start = true }: { start?: boolean } = {}) {
  const released = useKiReleased();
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
        skeleton: start ? <ChatStart kind="loading" /> : <KiTimelineSkeleton />,
      }}
      composer={<ChatComposer kind="loading" />}
    />
  );
}
