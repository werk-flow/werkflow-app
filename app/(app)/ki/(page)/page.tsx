import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { KiChat } from '@/components/ki/ki-chat';
import { KiPageSkeleton } from '@/components/loading-states/ki-page-skeleton';
import { ChatPage } from '@/components/shared/chat-page';
import { TextLink } from '@/components/ui/text-link';
import { AI_MEMORY_PAGE_TITLE, AI_NOT_RELEASED_NOTICE, AI_PRODUCT_NAME } from '@/lib/ai/name';
import { readAiOrganizationSwitch } from '@/lib/ai/settings';
import { readKiStarters } from '@/lib/ai/starters';
import { getAiThreadOpening, getAiThreadPage } from '@/lib/ai/thread-reads';
import { resolveActionContext } from '@/lib/org/action-context';
import { uuidSchema } from '@/lib/validation/uuid';
import { canAdminister } from '@/lib/org/can-administer';

type SearchParams = Promise<{ chat?: string | string[] }>;

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <ChatPage
      kind="notice"
      title={AI_PRODUCT_NAME}
      state={{ kind: 'ready', content: <p className="text-sm text-muted-foreground">{children}</p> }}
    />
  );
}

const loadError = (
  <ChatPage
    kind="notice"
    title={AI_PRODUCT_NAME}
    state={{ kind: 'failed', message: `${AI_PRODUCT_NAME} konnte nicht geladen werden` }}
  />
);

// One page for the new chat (`/ki`) and every thread (`/ki?chat=<id>`):
// switching threads changes only the address, so the page and its composer stay.
async function KiData({ chat }: { chat: Awaited<SearchParams>['chat'] }) {
  const parsed = chat === undefined ? null : uuidSchema.safeParse(chat);
  if (parsed?.success === false) notFound();
  const threadId = parsed?.success ? parsed : null;
  const auth = await resolveActionContext();
  if (!auth.success) return loadError;
  const { orgId, userId, role } = auth.context;
  const access = await readAiOrganizationSwitch(orgId);
  if (access === 'load_failed') return loadError;
  if (!access.released) return <Notice>{AI_NOT_RELEASED_NOTICE}</Notice>;
  if (!access.enabled)
    return (
      <Notice>
        {AI_PRODUCT_NAME} ist in deinem Betrieb ausgeschaltet.{' '}
        {canAdminister(role) ? (
          <TextLink href="/einstellungen/organisation">In den Einstellungen einschalten</TextLink>
        ) : (
          'Ein Admin kann sie in den Einstellungen einschalten.'
        )}{' '}
        <TextLink href="/ki/gedaechtnis">{AI_MEMORY_PAGE_TITLE}</TextLink>
      </Notice>
    );
  const [threads, window, starters] = await Promise.all([
    getAiThreadPage({ organizationId: orgId }),
    threadId ? getAiThreadOpening({ organizationId: orgId, threadId: threadId.data }) : null,
    readKiStarters(auth.context),
  ]);
  // A thread this person does not have here, such as the last one after an organization switch,
  // opens the new chat; the page then drops the address.
  const missing = window !== null && !window.success && window.error === 'not_found';
  if (!threads.success || (window && !window.success && !missing)) return loadError;
  return (
    <KiChat
      organizationId={orgId}
      userId={userId}
      role={role}
      initialThreadId={threadId && !missing ? threadId.data : null}
      initialThreads={{
        threads: threads.threads,
        hasMore: threads.hasMore,
        total: threads.total ?? threads.threads.length,
      }}
      initialWindow={window?.success ? window.window : null}
      initialThread={window?.success ? window.thread : null}
      renderedAt={new Date().toISOString()}
      starters={starters}
    />
  );
}

export default async function KiPage({ searchParams }: { searchParams: SearchParams }) {
  const { chat } = await searchParams;
  return (
    <Suspense fallback={<KiPageSkeleton start={chat === undefined} />}>
      <KiData chat={chat} />
    </Suspense>
  );
}
