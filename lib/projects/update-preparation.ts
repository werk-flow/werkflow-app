import 'server-only';

import type { ActionFailure } from '@/lib/action-result';
import { validateSiteAndContactForClient } from '@/lib/clients/site-contact-validation';
import { loggedRead } from '@/lib/data/read-request-cache';
import { openedColumns } from '@/lib/supabase/opened-columns';
import type { AdminClient } from '@/lib/supabase/admin';
import type { z } from '@/lib/zod';
import type { updateProjectArgumentsSchema } from './action-schemas';

/** A project edit after the boundary parse. */
type ProjectUpdateChanges = z.output<typeof updateProjectArgumentsSchema>['input'];

/** The project columns the edit changes, as `update_shown_project` takes them. */
function projectChangeColumns(
  input: ProjectUpdateChanges,
  stored: Readonly<Record<string, unknown>>,
  customer: { clientChanged: boolean; resultingSiteId: string | null; resultingContactId: string | null },
): Record<string, unknown> | null {
  const updateData: Record<string, unknown> = {};
  if (input.name !== undefined) updateData.name = input.name.trim();
  if (input.description !== undefined) updateData.description = input.description?.trim() || null;
  if (input.clientId !== undefined) updateData.client_id = input.clientId || null;
  if (input.siteId !== undefined || customer.clientChanged) updateData.site_id = customer.resultingSiteId;
  if (input.contactId !== undefined || customer.clientChanged)
    updateData.contact_id = customer.resultingContactId;
  if (input.projectNumber !== undefined) updateData.project_number = input.projectNumber?.trim() || null;
  if (input.plannedStartDate !== undefined) updateData.planned_start_date = input.plannedStartDate || null;
  if (input.plannedEndDate !== undefined) updateData.planned_end_date = input.plannedEndDate || null;
  if (Object.keys(updateData).length === 0) return null;
  if (input.expected) updateData._expected = openedColumns(input.expected);
  else if (customer.clientChanged) {
    // An edit without opened values still must not clear a site or contact saved after this read.
    updateData._expected = Object.fromEntries(
      Object.entries(stored).filter(([column]) => column in updateData),
    );
  }
  return updateData;
}

/**
 * Checks a project edit against the stored project and returns the changed
 * columns for `update_shown_project`. It writes nothing. The caller has
 * established the actor's right to edit projects of the organization.
 */
export async function prepareProjectUpdate(
  admin: AdminClient,
  orgId: string,
  projectId: string,
  input: ProjectUpdateChanges,
): Promise<{ success: true; changes: Record<string, unknown> } | ActionFailure> {
  const { data: existing, error: fetchError } = await loggedRead(
    'updateProject: stored project read failed',
    admin
      .from('projects')
      .select(
        'client_id, site_id, contact_id, name, description, project_number, planned_start_date, planned_end_date',
      )
      .eq('id', projectId)
      .eq('organization_id', orgId)
      .maybeSingle(),
  );
  if (fetchError) return { success: false, error: 'load_failed' };
  if (!existing) return { success: false, error: 'project_not_found' };
  // The Projekt's page lives under its number: without one nobody could open it again.
  if (input.projectNumber !== undefined && !input.projectNumber?.trim()) {
    return { success: false, error: 'project_number_required' };
  }

  const resultingClientId = input.clientId !== undefined ? input.clientId || null : existing.client_id;
  const openedClientId =
    input.expected?.clientId === undefined ? existing.client_id : input.expected.clientId;
  // Check before validating the site and contact against a different customer.
  if (
    existing.client_id !== openedClientId &&
    (input.clientId === undefined || resultingClientId !== existing.client_id)
  ) {
    return { success: false, error: 'project_changed' };
  }

  if (input.clientId !== undefined && input.clientId) {
    const { data: client, error: clientError } = await loggedRead(
      'updateProject: customer read failed',
      admin.from('clients').select('id').eq('id', input.clientId).eq('organization_id', orgId).maybeSingle(),
    );
    if (clientError) return { success: false, error: 'load_failed' };
    if (!client) return { success: false, error: 'client_not_found' };
  }

  // Another customer than the form opened with takes that customer's site and contact away. A repeat sends the same.
  const clientChanged = resultingClientId !== openedClientId;
  const resultingSiteId =
    input.siteId !== undefined ? input.siteId || null : clientChanged ? null : existing.site_id;
  const resultingContactId =
    input.contactId !== undefined ? input.contactId || null : clientChanged ? null : existing.contact_id;

  if (input.siteId !== undefined || input.contactId !== undefined || clientChanged) {
    const siteContactCheck = await validateSiteAndContactForClient(
      admin,
      orgId,
      resultingClientId,
      resultingSiteId,
      resultingContactId,
    );
    if (!siteContactCheck.success) {
      return siteContactCheck;
    }
  }

  const updateData = projectChangeColumns(input, existing, {
    clientChanged,
    resultingSiteId,
    resultingContactId,
  });

  return updateData ? { success: true, changes: updateData } : { success: false, error: 'no_changes' };
}
