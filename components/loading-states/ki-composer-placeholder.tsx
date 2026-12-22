'use client';

import { ChatComposer } from '@/components/shared/chat-composer';
import { KiAttachButtons } from '@/components/ki-composer-parts';
import { useMediaQuery } from '@/hooks/use-media-query';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { kiComposerPlaceholder } from '@/lib/ui/ki-notes';

const nothing = (): void => undefined;

/**
 * The KI composer as the page draws it, in its place and look, while the page loads. It is inert: what the
 * person typed now would be lost when the page's own composer takes its place.
 */
export function KiComposerPlaceholder({ open }: { open: boolean }): React.JSX.Element {
  const wide = useMediaQuery('(min-width: 48rem)');
  return (
    <div inert>
      <ChatComposer
        kind="send"
        answerPending={false}
        onSubmit={(event) => event.preventDefault()}
        tools={<KiAttachButtons onSelect={nothing} />}
        id="ki-composer-loading"
        label={`Nachricht an ${AI_PRODUCT_NAME}`}
        value=""
        placeholder={kiComposerPlaceholder(open, wide)}
        onChange={nothing}
        onKeyDown={nothing}
        notes={null}
      />
    </div>
  );
}
