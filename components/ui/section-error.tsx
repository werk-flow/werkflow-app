'use client';

import { useRetryFocus } from '@/components/ui/retry-focus';
import { SectionErrorView } from '@/components/ui/section-error-view';
import type { ReadFailure } from '@/hooks/use-client-read';
import { useServerAction } from '@/hooks/use-server-action';

/** What a region says when its caller knows nothing more precise: the failure stays inside it. */
const REST_WORKS = 'Alles andere kannst du weiter nutzen.';

/** A message names what failed in its first sentence; what follows says what that means. */
function splitMessage(message: string): { what: string; rest: string } {
  const [what = message, ...rest] = message.trim().split(/(?<=\p{L}{2}[.!?])\s+/u);
  return { what: what.replace(/\.$/, ''), rest: rest.join(' ') };
}

/**
 * The failure of one section or page region, in the region's place: what
 * failed, what still works, and the retry (loading canon: sections load and
 * fail independently; the rest of the page stays usable). `ErrorText` is the
 * inline form error. Announces once via `role="alert"`; the retry is named
 * „Erneut versuchen“, so every failed region offers the same step. Only a
 * failed message of the person, which the retry sends again, names it
 * „Erneut senden“.
 *
 * `title` names what failed and `children` say what still works; a title of
 * several sentences, such as a stored message, splits after the first. A
 * failed client read passes `failure` (hooks/use-client-read.ts), which brings
 * its message and its retry together. A retry that returns a promise, such as
 * a live view's `replace`, keeps the button pending until it settles, never
 * while a background read of the view runs: a stuck read must not disable the
 * step that replaces it. Without a retry the region lists what has to be put
 * right first.
 */
export function SectionError({
  title,
  className,
  retryRef,
  retryLabel = 'Erneut versuchen',
  held = false,
  ...content
}: {
  className?: string | undefined;
  /** Lets a form point to the retry, for a step that needs the read first. */
  retryRef?: React.Ref<HTMLButtonElement>;
  retryLabel?: 'Erneut versuchen' | 'Erneut senden';
  /**
   * A failure the region keeps as its content, such as a chat's failed answer: the same block, but not a
   * failed read, so it says so politely instead of as an alert and keeps its sign without a retry.
   */
  held?: boolean;
} & (
  | { failure: ReadFailure; title?: string; children?: never; onRetry?: never; retryPending?: never }
  | {
      failure?: never;
      title: string;
      children?: React.ReactNode;
      onRetry: () => Promise<unknown> | void;
      retryPending?: boolean;
    }
  | { failure?: never; title: string; children: React.ReactNode; onRetry?: never; retryPending?: never }
)) {
  const onRetry = content.failure ? content.failure.retry : content.onRetry;
  const retry = useServerAction(async () => {
    await onRetry?.();
  });
  const retryPending =
    retry.isPending || (content.failure ? content.failure.retrying : (content.retryPending ?? false));
  const { ref: noticeRef, onRetry: keepFocus } = useRetryFocus(retryPending);
  const { what, rest } = splitMessage(title ?? content.failure?.message ?? '');
  const detail = title ? content.failure?.message : undefined;
  return (
    <SectionErrorView
      ref={noticeRef}
      title={what}
      held={held}
      className={className}
      retryRef={retryRef}
      retry={
        onRetry && {
          label: retryLabel,
          pending: retryPending,
          onClick: () => {
            keepFocus();
            void retry.run();
          },
        }
      }
    >
      {content.children ?? (detail || rest || REST_WORKS)}
    </SectionErrorView>
  );
}
