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
  const orphanIds: string[] = [];
  for (const userId of candidates) {
    const counts = await Promise.all([
      client.countMemberships(userId),
      client.countOwnedOrganizations(userId),
    ]);
    if (counts.some(({ error, count }) => error || !Number.isSafeInteger(count)))
      throw new Error('Demo reset stopped because an account lookup failed');
    if (counts.every(({ count }) => count === 0)) orphanIds.push(userId);
  }

  for (const userId of orphanIds) {
    const { error } = await client.deleteUser(userId);
    if (error) throw new Error('Failed to delete orphaned account');
  }
  return orphanIds.length;
}
