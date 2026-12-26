import 'server-only';

import { offerLetterhead } from '@/lib/company-profile/letterhead';
import { readCompanyProfile } from '@/lib/company-profile/reads';
import { loggedRead } from '@/lib/data/read-request-cache';
import type { ActionContext } from '@/lib/org/action-context';
import type { AdminClient } from '@/lib/supabase/admin';
import type { PhotoLinkSender } from './link-message';

type PhotoLinkBusiness = PhotoLinkSender & {
  /** The lines of its address, none without a saved one. */
  address: string[];
};

/**
 * The business as its customer knows it: name, address and phone number of its document profile. Without a saved
 * name the organization's own stands in; without a phone number the message names none. Null when a read failed.
 */
export async function readPhotoLinkSender(
  admin: AdminClient,
  caller: Pick<ActionContext, 'orgId' | 'isManagerOrAbove'>,
): Promise<PhotoLinkBusiness | null> {
  const stored = await readCompanyProfile(admin, caller);
  if (!stored.success) return null;
  const { details } = stored.profile;
  const sender = {
    name: details.companyName.trim(),
    address: offerLetterhead(details, {}, '').sender.addressLines,
    phone: details.phone.trim() || null,
  };
  if (sender.name) return sender;
  const { data, error } = await loggedRead(
    'readPhotoLinkSender: organization read failed',
    admin.from('organizations').select('name').eq('id', caller.orgId).single(),
  );
  if (error) return null;
  return { ...sender, name: data.name };
}
