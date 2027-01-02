'use client';

import { useSyncExternalStore, type ReactElement } from 'react';

import { ListPanesTitle } from '@/components/shared/list-panes';
import { RoleName } from '@/components/sidebar/role-name';
import { SkeletonWords } from '@/components/ui/skeleton';
import { useUserProfile } from '@/components/user/user-profile-context';
import { subscribeToHour } from '@/hooks/use-wall-clock-tick';
import { greetByName, greetingWords, LONGEST_GREETING, type GreetingWords } from '@/lib/ui/greeting';

/**
 * The office's start page greets in its title's place; the page's name stays for assistive technology. The browser
 * hydrates with the server's `words` and then follows the Berlin hour. A loading page's server does not know the
 * hour (`words` null), so there the greeting holds its room unseen.
 */
export function OfficeGreeting({ words: atLoad }: { words: GreetingWords | null }): ReactElement {
  const firstName = useUserProfile().profile?.firstName ?? null;
  const words = useSyncExternalStore(
    subscribeToHour,
    () => greetingWords(new Date()),
    () => atLoad,
  );
  const room = greetByName(LONGEST_GREETING, firstName);
  return (
    <>
      <span className="sr-only">
        <RoleName href="/dashboard" />
        {words && ': '}
      </span>
      {words ? (
        <ListPanesTitle room={room}>{greetByName(words, firstName)}</ListPanesTitle>
      ) : (
        <SkeletonWords>{room}</SkeletonWords>
      )}
    </>
  );
}
