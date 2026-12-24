import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getAuthenticatedUser } from '@/lib/data/cached';
import { readOpenReservation, userHasOrganizations } from '@/lib/subscription/helpers';

import { CreateOrganizationScreen } from './create-organization-screen';

export const metadata: Metadata = {
  title: 'Organisation erstellen - WerkFlow',
};

export default async function CreateOrganizationPage() {
  const user = await getAuthenticatedUser();

  if (!user) {
    redirect('/login');
  }

  // Only a paid Checkout's reservation creates an organization, the first or
  // a further one; without it a member goes to the dashboard, anyone else pays first.
  const reservation = await readOpenReservation(user.id);
  if (!reservation?.holdsSubscription) {
    redirect((await userHasOrganizations(user.id)) ? '/dashboard' : '/upgrade');
  }

  return <CreateOrganizationScreen />;
}
