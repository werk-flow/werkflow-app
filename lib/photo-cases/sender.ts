import 'server-only';

import { readCompanyProfile } from '@/lib/company-profile/reads';
import { loggedRead } from '@/lib/data/read-request-cache';
import type { ActionContext } from '@/lib/org/action-context';
import type { AdminClient } from '@/lib/supabase/admin';
import type { PhotoLinkSender } from './link-message';

/**
 * The business as its customer knows it: name and phone number of its document profile. Without a saved
 * name the organization's own stands in; without a phone number the message names none. Null when a read failed.
 */
export async function readPhotoLinkSender(
  admin: AdminClient,
  caller: Pick<ActionContext, 'orgId' | 'isManagerOrAbove'>,
): Promise<PhotoLinkSender | null> {
  const stored = await readCompanyProfile(admin, caller);
  if (!stored.success) return null;
  const { companyName, phone } = stored.profile.details;
  const sender = { name: companyName.trim(), phone: phone.trim() || null };
  if (sender.name) return sender;
  const { data, error } = await loggedRead(
    'readPhotoLinkSender: organization read failed',
    admin.from('organizations').select('name').eq('id', caller.orgId).single(),
  );
  if (error) return null;
  return { ...sender, name: data.name };
}
