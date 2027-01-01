import { expect, type Page } from '@playwright/test';

import { SEND_INVITE_MESSAGES } from '../../components/mitarbeiter/invite-messages';
import { ROLE_LABELS } from '../../lib/roles';
import { StagingFailure, type MemberRole } from '../../lib/testing/staging/runs';
import { hydrated } from '../../tests/golden/support/steps/interaction';
import { pendingInviteCode, readDev, signIn, type Actor, type Kit, type RunOrganization } from './kit';

/** Invites each member role through the Admin's Mitarbeiter page, as an Admin does. */
export async function inviteMembers(page: Page, members: ReadonlyMap<MemberRole, Actor>): Promise<void> {
  for (const [role, member] of members) {
    await page.goto('/mitarbeiter');
    await hydrated(page);
    await page.getByRole('button', { name: 'Mitarbeiter einladen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Mitarbeiter einladen' });
    await dialog.getByRole('textbox', { name: /^E-Mail-Adresse/ }).fill(member.email);
    await dialog.getByRole('combobox', { name: /^Rolle/ }).click();
    await page.getByRole('option', { name: ROLE_LABELS[role], exact: true }).click();
    await dialog.getByRole('button', { name: 'Einladung senden' }).click();
    const banner = page.getByText(/^Einladung an .+ (?:wurde gesendet\.|konnte nicht gesendet werden: .+)$/);
    await expect(banner).toBeVisible({ timeout: 30_000 });
    const outcome = await banner.innerText();
    if (!outcome.endsWith('wurde gesendet.')) {
      // The banner names the invitee's address: only the code of its known reason is printed.
      const reason = Object.entries(SEND_INVITE_MESSAGES).find(([, message]) => outcome.endsWith(message));
      throw new StagingFailure(`The ${role} invite failed: ${reason?.[0] ?? 'unknown reason'}.`);
    }
  }
}

/** Signs the invited member in and joins the run's organization, with the role its invite code grants. */
export async function joinOrganization(
  kit: Kit,
  page: Page,
  member: Actor,
  role: MemberRole,
  organization: RunOrganization,
): Promise<void> {
  const code = await pendingInviteCode(kit, organization, role);
  await signIn(page, member);
  await page.goto(`/login?invite_code=${code}`);
  await hydrated(page);
  await page.getByRole('button', { name: 'Einladung annehmen' }).click();
  await expect(page).toHaveURL(`/dashboard?joined=${organization.id}`, { timeout: 30_000 });
  const memberships = await readDev(kit, organization, {
    table: 'organization_members',
    columns: ['user_id', 'role'],
  });
  if (!memberships.some((row) => row.user_id === member.id && row.role === role))
    throw new StagingFailure(`Member ${member.id} holds no ${role} membership in the run organization.`);
}
