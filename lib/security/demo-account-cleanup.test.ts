import { expect, mock, test } from 'bun:test';
import { deleteOrphanedDemoAccounts } from './demo-account-cleanup';

test('the demo reset deletes only accounts with no memberships and no owned organizations', async () => {
  const deleteUser = mock(async () => ({ error: null }));
  const deleted = await deleteOrphanedDemoAccounts(new Set(['member', 'owner', 'orphan']), {
    countMemberships: async (id) => ({ count: id === 'member' ? 1 : 0, error: null }),
    countOwnedOrganizations: async (id) => ({ count: id === 'owner' ? 1 : 0, error: null }),
    deleteUser,
  });
  expect(deleteUser.mock.calls).toEqual([['orphan']]);
  expect(deleted).toBe(1);
});
