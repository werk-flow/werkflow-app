// The actual account deletion action over the in-memory database, Auth and
// Storage: what the database's rule or Auth refuses changes nothing, everyone
// is deleted softly first because only that asks the rule again, the files go
// next, a person without a personnel record then goes completely, what fails
// after the soft deletion stays for the nightly run, and a repeat after a lost
// answer succeeds. supabase/tests/account_login_deletion.sql owns the rule and what
// the database erases.
import assert from 'node:assert/strict';
import { AuthApiError, AuthSessionMissingError } from '@supabase/supabase-js';
import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { CALLER_ID, installActionWorld, tableRows } from './action-boundary-world';

const colleagueId = '30000000-0000-4000-8000-000000000002';
const world = installActionWorld({
  profiles: [{ id: CALLER_ID, first_name: 'Former', last_name: 'Employee', login_deleted_at: null }],
});
const { deleteAccount } = await import('@/lib/auth/actions');

const errors: unknown[][] = [];
console.error = (...entry: unknown[]) => errors.push(entry);

let rule: { data: unknown; error: { message: string } | null } = { data: null, error: null };
world.rpc = ({ name, args }) => {
  assert.equal(name, 'read_login_deletion_rule');
  assert.deepEqual(args, { p_user_id: CALLER_ID }, 'the rule was read for someone else');
  return rule;
};
const steps: string[] = [];
const deleteUser: typeof world.deleteUser = (userId, softly) => {
  steps.push(`${softly ? 'soft' : 'hard'} with ${ownFiles().length} files`);
  assert.equal(userId, CALLER_ID);
  return { error: null };
};
world.deleteUser = deleteUser;
const ownFiles = (): string[] =>
  (world.files['profile-avatars'] ?? []).filter((path) => path.startsWith(`${CALLER_ID}/`));
const storeFiles = (): void => {
  world.files['profile-avatars'] = [
    ...Array.from({ length: 130 }, (_, index) => `${CALLER_ID}/old-${index}.png`),
    `${CALLER_ID}/folder/deep/picture.png`,
    `${CALLER_ID}//nameless.png`,
    `${colleagueId}/picture.png`,
  ];
};

// A signed-out caller reaches neither the database nor Auth.
world.callerId = null;
assert.deepEqual(await deleteAccount(), { success: false, error: 'not_authenticated' });
assert.equal(world.adminClientRequests, 0);
world.callerId = CALLER_ID;

// What the rule refuses, or a rule that cannot be read or understood, changes nothing.
storeFiles();
for (const [answer, error] of [
  [{ data: 'has_access', error: null }, 'has_memberships'],
  [{ data: 'owns_organization', error: null }, 'owns_organization'],
  [{ data: null, error: { message: 'connection failure' } }, 'delete_failed'],
  [{ data: 'a_later_rule', error: null }, 'delete_failed'],
] as const) {
  rule = answer;
  assert.deepEqual(await deleteAccount(), { success: false, error });
}
assert.deepEqual(world.deletedUserIds, []);
assert.equal(ownFiles().length, 132, 'a refused deletion removed files');

// Auth's refusal, as when access came back at the same moment, keeps the pictures too.
rule = { data: 'erase', error: null };
world.deleteUser = (_userId, softly) => {
  steps.push(softly ? 'refused soft' : 'refused hard');
  return { error: { message: 'login_deletion_refused' } };
};
assert.deepEqual(await deleteAccount(), { success: false, error: 'delete_failed' });
assert.deepEqual(steps.splice(0), ['refused soft']);
assert.equal(ownFiles().length, 132, 'a deletion Auth refused removed files');
world.deleteUser = deleteUser;

// The login goes first, then every file, also past one listing and in subfolders; a colleague's stays.
rule = { data: 'keep_record', error: null };
assert.deepEqual(await deleteAccount(), { success: true });
assert.deepEqual(steps.splice(0), ['soft with 132 files']);
assert.deepEqual(world.files['profile-avatars'], [`${colleagueId}/picture.png`]);

// Nobody's records name the person: the emptied login goes completely, after its files.
storeFiles();
rule = { data: 'erase', error: null };
assert.deepEqual(await deleteAccount(), { success: true });
assert.deepEqual(steps.splice(0), ['soft with 132 files', 'hard with 0 files']);

// Once the login is gone the person cannot try again: a failure is logged for the nightly run.
storeFiles();
errors.length = 0;
world.storageFails = true;
assert.deepEqual(await deleteAccount(), { success: true });
assert.deepEqual(steps.splice(0), ['soft with 132 files']);
assert.equal(errors.length, 1);
world.storageFails = false;

// The answer of a finished deletion was lost: Auth rejects the session, and the repeat succeeds.
const tokenOf = (sub: string): string =>
  `header.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.signature`;
world.callerId = null;
world.sessionToken = tokenOf(CALLER_ID);
const repeat = (error: AuthApiError | AuthSessionMissingError) => {
  world.rejectedTokens = { [tokenOf(CALLER_ID)]: error };
  return deleteAccount();
};
const signedOut = { success: false, error: 'not_authenticated' } as const;
const deletionsBefore = world.deletedUserIds.length;
assert.deepEqual(
  await repeat(new AuthSessionMissingError()),
  signedOut,
  'a mere sign-out counted as a deletion',
);
world.tables.profiles = tableRows(world, 'profiles').map((row) => ({
  ...row,
  login_deleted_at: '2026-12-24T09:00:00Z',
}));
assert.deepEqual(await repeat(new AuthSessionMissingError()), { success: true });
assert.deepEqual(
  await repeat(new AuthApiError('invalid JWT', 401, 'bad_jwt')),
  signedOut,
  'a forged token learned that a login is deleted',
);
assert.deepEqual(await repeat(new AuthApiError('gone', 403, 'user_not_found')), { success: true });
// Neither an outage of Auth nor an unreadable profile is a sign-out.
await assert.rejects(repeat(new AuthApiError('unavailable', 503, undefined)), AuthUnavailableError);
world.failingTables.add('profiles');
await assert.rejects(repeat(new AuthSessionMissingError()), AuthUnavailableError);
assert.equal(world.deletedUserIds.length, deletionsBefore, 'the repeat deleted again');

console.info('Account deletion boundaries passed');
