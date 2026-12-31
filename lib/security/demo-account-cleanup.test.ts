import { expect, mock, spyOn, test } from 'bun:test';
import { deleteOrphanedDemoAccounts } from './demo-account-cleanup';

test('the demo reset deletes only accounts with no memberships and no owned organizations', async () => {
  const deleteUser = mock(async () => ({ error: null }));
  const deleted = await deleteOrphanedDemoAccounts(new Set(['member', 'owner', 'orphan']), {
    countMemberships: async (id) => ({ count: id === 'member' ? 1 : 0, error: null }),
    countOwnedOrganizations: async (id) => ({ count: id === 'owner' ? 1 : 0, error: null }),
    deleteUser,
  });
  expect(deleteUser).toHaveBeenCalledTimes(1);
  expect(deleteUser).toHaveBeenCalledWith('orphan');
  expect(deleted).toBe(1);
});

test('the demo reset keeps an account that joins an organization while an earlier one is deleted', async () => {
  const members = new Set<string>();
  const deleteUser = mock(async () => {
    members.add('joins later');
    return { error: null };
  });
  const deleted = await deleteOrphanedDemoAccounts(new Set(['orphan', 'joins later']), {
    countMemberships: async (id) => ({ count: members.has(id) ? 1 : 0, error: null }),
    countOwnedOrganizations: async () => ({ count: 0, error: null }),
    deleteUser,
  });
  expect(deleteUser).toHaveBeenCalledTimes(1);
  expect(deleteUser).toHaveBeenCalledWith('orphan');
  expect(deleted).toBe(1);
});

test('the demo reset keeps an account whose second count fails', async () => {
  const deleteUser = mock(async () => ({ error: null }));
  const cleanup = deleteOrphanedDemoAccounts(new Set(['orphan', 'unverified']), {
    countMemberships: async () => ({ count: 0, error: null }),
    countOwnedOrganizations: async () => ({
      count: deleteUser.mock.calls.length > 0 ? null : 0,
      error: null,
    }),
    deleteUser,
  });
  await expect(cleanup).rejects.toThrow();
  expect(deleteUser).toHaveBeenCalledTimes(1);
  expect(deleteUser).toHaveBeenCalledWith('orphan');
});

test('the demo reset logs why a deletion failed and stops', async () => {
  const log = spyOn(console, 'error').mockImplementation(() => {});
  const deleteUser = mock(async () => ({ error: { code: 'user_not_found', message: 'private' } }));
  try {
    const cleanup = deleteOrphanedDemoAccounts(new Set(['orphan', 'later orphan']), {
      countMemberships: async () => ({ count: 0, error: null }),
      countOwnedOrganizations: async () => ({ count: 0, error: null }),
      deleteUser,
    });
    await expect(cleanup).rejects.toThrow('Failed to delete orphaned account');
    expect(deleteUser).toHaveBeenCalledTimes(1);
    expect(log.mock.calls).toEqual([['[demo-reset] account deletion failed', { code: 'user_not_found' }]]);
  } finally {
    log.mockRestore();
  }
});

for (const query of ['countMemberships', 'countOwnedOrganizations'] as const) {
  for (const [failure, result] of [
    ['an error', { count: null, error: new Error('lookup failed') }],
    ['a missing count', { count: null, error: null }],
    ['zero with an error', { count: 0, error: new Error('lookup failed') }],
  ] as const) {
    test(`the demo reset stops before the first deletion when ${query} returns ${failure} for a later account`, async () => {
      const deleteUser = mock(async () => ({ error: null }));
      const zero = { count: 0, error: null };
      const cleanup = deleteOrphanedDemoAccounts(new Set(['orphan', 'unverified']), {
        countMemberships: async () => zero,
        countOwnedOrganizations: async () => zero,
        [query]: async (id: string) => (id === 'unverified' ? result : zero),
        deleteUser,
      });
      await expect(cleanup).rejects.toThrow();
      expect(deleteUser).not.toHaveBeenCalled();
    });
  }
}
