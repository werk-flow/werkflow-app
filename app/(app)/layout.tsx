import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { OrganizationProvider } from '@/components/organization/organization-context';
import { OrganizationClientScope } from '@/components/organization/organization-client-scope';
import { OrganizationRealtimeBridge } from '@/components/organization/organization-realtime-bridge';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { BannerProvider } from '@/components/ui/banner';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { AppShell } from '@/components/sidebar/app-shell';
import { ClockFAB } from '@/components/clock-fab';
import { ActiveJobsProvider } from '@/components/active-jobs-provider';
import { ClockStateProvider } from '@/components/clock-state-provider';
import { AppShellSkeleton } from '@/components/sidebar/app-shell-skeleton';
import { getCachedUser, getCachedMemberships, getCachedUserProfile } from '@/lib/data/cached';
import type { UserProfile } from '@/lib/profile-reference';
import { getAuthenticatedRedirectPath } from '@/lib/auth/redirects';
import { CURRENT_ORG_COOKIE, resolveActiveOrgId } from '@/lib/org/cookies';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { aiNavEntry } from '@/components/sidebar/ai-nav-entry';
import { automationsNavEntry } from '@/components/sidebar/automations-nav-entry';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { readAutomationReleases } from '@/lib/photo-cases/release-gate';

// The profile reader logs its failure and caches nothing. The shell then
// renders without the profile, and UserProfileProvider reads it once in the
// browser, so a failed read degrades this one request only.
async function readShellProfile(userId: string, email: string): Promise<UserProfile | null> {
  const profile = await getCachedUserProfile(userId, email).catch(() => null);
  return profile;
}

// The office's released organizations. A field worker reads nothing. A failed read leaves the entry out of
// this one request; the page and every action check the release themselves.
async function readAutomationOrganizationIds(userId: string): Promise<string[]> {
  const memberships = await getCachedMemberships(userId);
  const officeIds = memberships.filter(({ role }) => canDoOfficeWork(role)).map(({ orgId }) => orgId);
  return readAutomationReleases(officeIds).catch((error: unknown) => {
    logError('readAutomationOrganizationIds: release read failed', error);
    return [];
  });
}

async function AppProviders({ children }: { children: React.ReactNode }) {
  const [
    {
      data: { user },
    },
    cookieStore,
  ] = await Promise.all([getCachedUser(), cookies()]);

  if (!user) redirect('/login');

  const [memberships, activeOrgId, profile, automationOrganizationIds] = await Promise.all([
    getCachedMemberships(user.id),
    resolveActiveOrgId(cookieStore, user.id),
    readShellProfile(user.id, user.email ?? ''),
    readAutomationOrganizationIds(user.id),
  ]);

  if (memberships.length === 0) {
    redirect(await getAuthenticatedRedirectPath(user.id));
  }

  const activeOrgCookieNeedsSync =
    activeOrgId !== null && cookieStore.get(CURRENT_ORG_COOKIE)?.value !== activeOrgId;

  // Only a member of a released organization gets the entries of WerkFlow KI and „Automationen“; for
  // everyone else the prop stays absent, so their start-up and route payloads carry nothing of them.
  const aiOrganizationIds = memberships.map((membership) => membership.orgId).filter(isAiReleasedFor);
  const serverNavEntries = [
    ...(aiOrganizationIds.length > 0 ? [aiNavEntry(aiOrganizationIds)] : []),
    ...(automationOrganizationIds.length > 0 ? [automationsNavEntry(automationOrganizationIds)] : []),
  ];
  const shellNavEntries = serverNavEntries.length > 0 ? { serverNavEntries } : {};

  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={memberships}
        initialActiveOrgId={activeOrgId}
        initialActiveOrgCookieNeedsSync={activeOrgCookieNeedsSync}
      >
        <OrganizationClientScope organizationId={activeOrgId}>
          <RealtimeProvider>
            <UserProfileProvider initialProfile={profile}>
              <OpenDialogProvider>
                <OrganizationRealtimeBridge />
                {/* Optional runtime reads must not hold every route refresh. */}
                <ActiveJobsProvider>
                  <ClockStateProvider>
                    <AppShell initialOrganizationId={activeOrgId} {...shellNavEntries}>
                      {/* The bottom reserve: the clock dock publishes its height, and the page column ends above it.
                        The fallback is the dock's one-row height (on a phone its line, from the tablet width its
                        button, with padding and border), so the first paint already leaves it free and hydration
                        moves nothing. */}
                      <div className="h-full pb-[var(--clock-dock-height,2.75rem)] md:pb-[var(--clock-dock-height,calc(4.5rem_+_1px))]">
                        {children}
                      </div>
                    </AppShell>
                    <ClockFAB />
                  </ClockStateProvider>
                </ActiveJobsProvider>
              </OpenDialogProvider>
            </UserProfileProvider>
          </RealtimeProvider>
        </OrganizationClientScope>
      </OrganizationProvider>
    </BannerProvider>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<AppShellSkeleton />}>
      <AppProviders>{children}</AppProviders>
    </Suspense>
  );
}
