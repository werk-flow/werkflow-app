import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { OfficeGreeting } from '@/components/dashboard/office-greeting';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { BannerProvider } from '@/components/ui/banner';
import { UserProfileContext } from '@/components/user/user-profile-context';
import { inertRouter } from '@/lib/testing/inert-router';
import { greetingWords } from '@/lib/ui/greeting';

const MORNING = greetingWords(new Date('2027-01-04T07:00:00Z'));

/** The title as the server sends it: what stays hidden from sight, then what the page shows. */
function titleFor(firstName: string, words: typeof MORNING | null): string {
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <BannerProvider>
        <OrganizationProvider
          initialMemberships={[
            { orgId: 'org-a', name: 'Musterbetrieb', uniqueCode: 'A', role: 'buero', joinedAt: '2026-01-01' },
          ]}
          initialActiveOrgId="org-a"
          initialActiveOrgCookieNeedsSync={false}
        >
          <UserProfileContext
            value={{
              profile: { id: 'u', firstName, lastName: '', email: '', avatarPath: null, avatarUrl: null },
              isLoading: false,
              shellVersion: 0,
              readFailed: false,
              refreshProfile: async () => {},
            }}
          >
            <OfficeGreeting words={words} />
          </UserProfileContext>
        </OrganizationProvider>
      </BannerProvider>
    </AppRouterContext.Provider>,
  );
}

test('the office start greets by name, keeps its page name for assistive technology and never shows a missing name', () => {
  expect(titleFor('Mara', MORNING)).toBe('<span class="sr-only">Start: </span>Guten Morgen, Mara');
  expect(titleFor('', MORNING)).toBe('<span class="sr-only">Start: </span>Guten Morgen');
});

test('while the hour is unknown the office start names its page and shows no greeting', () => {
  const title = titleFor('Mara', null);
  expect(title).toStartWith('<span class="sr-only">Start</span>');
  // Unseen, it holds the longest greeting's room.
  expect(title).toMatch(/aria-hidden="true"[^>]*><div class="invisible">Guten Morgen, Mara</);
});
