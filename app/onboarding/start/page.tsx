import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getAuthenticatedUser } from '@/lib/data/cached';
import { readOwnLatestJoinRequest } from '@/lib/org/join-requests';

import { OnboardingChoices } from './onboarding-choices';

export const metadata: Metadata = {
  title: 'Onboarding - WerkFlow',
};

export default async function OnboardingStartPage() {
  // A person whose join request waits goes straight to the waiting state.
  const user = await getAuthenticatedUser();
  if (!user) redirect('/login');
  const latest = await readOwnLatestJoinRequest(user.id);
  if (!latest.success) throw new Error('join_request_read_failed');
  if (latest.request?.status === 'pending') redirect('/onboarding/join-organization');

  return <OnboardingChoices />;
}
