import 'server-only';

import type { User } from '@supabase/supabase-js';
import { getCachedMemberships, getUserWithMemberships } from '@/lib/data/cached';
import { getOptionalSupabaseUrl } from '@/lib/env/public';
import { getSiteUrl } from '@/lib/env/server';
import { logError } from '@/lib/logging';
import { canAdminister } from '@/lib/org/can-administer';
import type { AdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// Only Auth's app metadata identifies the journey. The address and name must agree with it.
const photoAdmin = z.object({
  id: uuidSchema,
  email: z.string(),
  email_confirmed_at: z.iso.datetime({ offset: true }),
  app_metadata: z.object({
    werkflow_agent_run: z.string().regex(/^20\d{6}-\d{4}-[0-9a-f]{6}$/),
    werkflow_agent_journey: z.literal('photo-link'),
    werkflow_agent_issuance: z.string().regex(/^[0-9a-f]{48}$/),
    werkflow_agent_retired: z.literal(undefined).optional(),
  }),
});

function photoIssuance(user: User, name: string): string | null {
  const actor = photoAdmin.safeParse(user);
  if (!actor.success) return null;
  const { werkflow_agent_run: run, werkflow_agent_issuance: issuance } = actor.data.app_metadata;
  return actor.data.email === `delivered+agent-admin-${run}@resend.dev` && name === `Agenten-Test ${run}`
    ? issuance
    : null;
}

/** Separate from the completed subscription transaction. Only the journey depends on this write. */
export async function provisionPhotoJourneyRelease(
  admin: AdminClient,
  user: User,
  created: { organizationId: string; name: string; uniqueCode: string },
): Promise<void> {
  if (
    process.env.VERCEL !== '1' ||
    process.env.VERCEL_ENV !== 'preview' ||
    process.env.VERCEL_GIT_COMMIT_REF !== 'main' ||
    getSiteUrl() !== 'https://werkflow-app-git-main-werkflows-projects.vercel.app' ||
    getOptionalSupabaseUrl() !== 'https://mbkkzuqjbdvzelqvuzcn.supabase.co'
  )
    return;

  try {
    const { organizationId, name, uniqueCode } = created;
    const issuance = photoIssuance(user, name);
    if (!issuance || !uuidSchema.safeParse(organizationId).success) return;

    const caller = await getUserWithMemberships();
    if (!caller || caller.user.id !== user.id || photoIssuance(caller.user, name) !== issuance) return;
    const memberships = await getCachedMemberships(user.id, caller);
    const [membership] = memberships;
    if (memberships.length !== 1 || membership?.orgId !== organizationId || !canAdminister(membership.role))
      return;

    // Bind the row to this exact creation, including the code the server generated for the RPC.
    const { data: org, error } = await admin
      .from('organizations')
      .select('id, admin_id, name, unique_code, organization_members(user_id, role)')
      .eq('id', organizationId)
      .eq('admin_id', user.id)
      .single();
    if (error) throw error;
    const [member] = org.organization_members;
    if (
      org.id !== organizationId ||
      org.admin_id !== user.id ||
      org.name !== name ||
      org.unique_code !== uniqueCode ||
      org.organization_members.length !== 1 ||
      member?.user_id !== user.id ||
      !canAdminister(member.role)
    )
      return;

    const release = await admin.from('automation_releases').insert({ organization_id: organizationId });
    if (release.error) throw release.error;
  } catch (error) {
    // best-effort: creation already committed. The journey fails if its release is missing.
    logError('provisionPhotoJourneyRelease: staging setup failed', error);
  }
}
