'use client';

import type { ReactElement } from 'react';

import { RoleName } from '@/components/sidebar/role-name';
import { SkeletonWords } from '@/components/ui/skeleton';
import { useUserProfile } from '@/components/user/user-profile-context';
import { greetByName, LONGEST_GREETING, type GreetingWords } from '@/lib/ui/greeting';

/**
 * The office's start page greets in its title's place; the page's name stays for assistive technology. The page
 * passes the words of the Berlin hour, so the browser renders what the server sent, and the shell knows the name.
 * While the hour is unknown (`words` null) the greeting holds its room unseen.
 */
export function OfficeGreeting({ words }: { words: GreetingWords | null }): ReactElement {
  const { profile } = useUserProfile();
  const title = greetByName(words ?? LONGEST_GREETING, profile?.firstName ?? null);
  return (
    <>
      <span className="sr-only">
        <RoleName href="/dashboard" />
        {words && ': '}
      </span>
      {words ? title : <SkeletonWords>{title}</SkeletonWords>}
    </>
  );
}
