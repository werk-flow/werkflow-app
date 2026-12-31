type CountQuery = PromiseLike<{ count: number | null; error: unknown }>;

type CleanupClient = {
  countMemberships(userId: string): CountQuery;
  countOwnedOrganizations(userId: string): CountQuery;
  deleteUser(userId: string): Promise<{ error: unknown }>;
};

export async function deleteOrphanedDemoAccounts(
  candidates: ReadonlySet<string>,
  client: CleanupClient,
): Promise<number> {
  let deletedUsers = 0;
  for (const userId of candidates) {
    const [{ count: memberships }, { count: owned }] = await Promise.all([
      client.countMemberships(userId),
      client.countOwnedOrganizations(userId),
    ]);
    if ((memberships ?? 0) > 0 || (owned ?? 0) > 0) continue;
    const { error } = await client.deleteUser(userId);
    if (error) throw new Error('Failed to delete orphaned account');
    deletedUsers += 1;
  }
  return deletedUsers;
}
