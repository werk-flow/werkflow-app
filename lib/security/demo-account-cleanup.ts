import { logError } from '../logging';

type CountQuery = PromiseLike<{ count: number | null; error: unknown }>;

type CleanupClient = {
  countMemberships(userId: string): CountQuery;
  countOwnedOrganizations(userId: string): CountQuery;
  deleteUser(userId: string): Promise<{ error: unknown }>;
};

async function isZero(subject: string, query: CountQuery): Promise<boolean> {
  const { count, error } = await query;
  if (error || !Number.isSafeInteger(count)) {
    logError(`[demo-reset] ${subject} count failed`, error ?? 'count_missing');
    throw new Error(`Demo reset stopped because an account's ${subject} count failed`);
  }
  return count === 0;
}

async function isOrphan(userId: string, client: CleanupClient): Promise<boolean> {
  const zeros = await Promise.all([
    isZero('membership', client.countMemberships(userId)),
    isZero('owned organization', client.countOwnedOrganizations(userId)),
  ]);
  return zeros.every(Boolean);
}

export async function deleteOrphanedDemoAccounts(
  candidates: ReadonlySet<string>,
  client: CleanupClient,
): Promise<number> {
  const orphanIds: string[] = [];
  for (const userId of candidates) if (await isOrphan(userId, client)) orphanIds.push(userId);

  let deleted = 0;
  for (const userId of orphanIds) {
    // An account can join an organization while the ones before it are deleted.
    if (!(await isOrphan(userId, client))) continue;
    const { error } = await client.deleteUser(userId);
    if (error) {
      logError('[demo-reset] account deletion failed', error);
      throw new Error('Failed to delete orphaned account');
    }
    deleted += 1;
  }
  return deleted;
}
