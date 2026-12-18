import { ChatMessage } from '@/components/shared/chat-message';

// The organization switch must not load the feature's live timeline.
export function KiTimelineSkeleton() {
  return (
    <ol aria-hidden="true" className="space-y-6">
      <ChatMessage kind="loading" />
      <ChatMessage kind="loading" />
    </ol>
  );
}
