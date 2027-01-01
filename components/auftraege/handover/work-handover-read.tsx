'use client';

import type { ReactElement } from 'react';

import { StaleRegion } from '@/components/shared/stale-region';
import { useUserProfile } from '@/components/user/user-profile-context';
import { useGroupRead } from '@/hooks/use-group-read';

/**
 * After a failed refresh the last read of the review stays, marked as outdated, with the reviewer's
 * selection and typed reasons. Only the same person keeps it: the app layout starts another
 * organization anew (`OrganizationClientScope`), and another address is another page.
 */
export function WorkHandoverRead({
  review,
  failure,
}: { review: ReactElement; failure?: never } | { review: null; failure: ReactElement }): ReactElement | null {
  const { shown, stale } = useGroupRead(review, useUserProfile().profile?.id);
  if (!shown) return failure ?? null;
  return (
    <StaleRegion fill {...stale}>
      {shown}
    </StaleRegion>
  );
}
