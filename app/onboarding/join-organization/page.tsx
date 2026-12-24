import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getAuthenticatedUser } from '@/lib/data/cached';
import { readOwnLatestJoinRequest } from '@/lib/org/join-requests';

import { JoinOrganizationScreen } from './join-organization-screen';

export const metadata: Metadata = {
  title: 'Organisation beitreten - WerkFlow',
};

export default async function JoinOrganizationPage() {
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect('/login');
  }

  // A failed read must not hide an open request behind an empty form.
  const latest = await readOwnLatestJoinRequest(user.id);
  if (!latest.success) throw new Error('join_request_read_failed');

  return <JoinOrganizationScreen request={latest.request} />;
}
