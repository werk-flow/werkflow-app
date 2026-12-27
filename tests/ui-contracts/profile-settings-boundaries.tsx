// Einstellungen → Profil with its real profile context. The spec decides what the browser's own reads answer;
// a save or a removal waits in the write gate.
import { Activity, useState, type ReactElement } from 'react';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { ProfileSettings } from '@/components/settings/profile-settings-form';
import { Button } from '@/components/ui/button';
import { BannerProvider } from '@/components/ui/banner';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import type { ProfileSettingsValues } from '@/lib/settings/schemas';
import { holdWrite } from './held-write-boundary';

const PERSON = '20000000-0000-4000-8000-0000000000c1';
const ORGANIZATION = '20000000-0000-4000-8000-00000000000a';

type ProfileWorld = {
  /** What the next reads answer: the row below, a session check that cannot complete or that refuses, or a failed row. */
  read: 'row' | 'identity-unavailable' | 'identity-rejected' | 'row-failed';
  row: { id: string; first_name: string | null; last_name: string | null; avatar_path: string | null };
  /** Uploaded and removed paths, in order. */
  storage: string[];
  refuseCleanup?: boolean;
  holdCleanup?: boolean;
  releaseCleanup?: () => void;
  holdRead?: boolean;
  releaseReads: (() => void)[];
};

declare global {
  interface Window {
    /** The server could not read the profile, so the browser reads it. */
    profileWithoutServerRead?: boolean;
    profileWorld: ProfileWorld;
  }
}

window.profileWorld = {
  read: window.profileWithoutServerRead ? 'identity-unavailable' : 'row',
  row: { id: PERSON, first_name: 'Mara', last_name: 'Muster', avatar_path: null },
  storage: [],
  releaseReads: [],
};

const IDENTITY_ERRORS = {
  'identity-unavailable': { name: 'AuthRetryableFetchError', status: 503 },
  'identity-rejected': { name: 'AuthApiError', status: 403, code: 'session_not_found' },
};

export function createSupabaseBrowserClient() {
  const { profileWorld: world } = window;
  return {
    auth: {
      getUser: async () =>
        world.read === 'identity-unavailable' || world.read === 'identity-rejected'
          ? { data: { user: null }, error: IDENTITY_ERRORS[world.read] }
          : { data: { user: { id: world.row.id, email: 'mara@example.com' } }, error: null },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => {
            if (world.holdRead) await new Promise<void>((resolve) => world.releaseReads.push(resolve));
            return world.read === 'row-failed'
              ? { data: null, error: { code: '57014' } }
              : { data: { ...world.row }, error: null };
          },
        }),
      }),
    }),
    storage: {
      from: () => ({
        upload: async (path: string) => {
          world.storage.push(`upload ${path.split('/')[0]}`);
          return { error: null };
        },
        remove: async (paths: string[]) => {
          world.storage.push(`remove ${paths.map((path) => path.split('/')[0]).join()}`);
          if (world.holdCleanup)
            await new Promise<void>((resolve) => {
              world.releaseCleanup = resolve;
            });
          return { error: world.refuseCleanup ? { status: 503 } : null };
        },
      }),
    },
  };
}

export async function updateProfileSettings(input: ProfileSettingsValues) {
  if (await holdWrite('profile-names', input)) return { success: false as const, error: 'update_failed' };
  Object.assign(window.profileWorld.row, { first_name: input.firstName, last_name: input.lastName });
  return { success: true as const, ...input };
}

export async function updateProfileAvatar(input: { avatarPath: string; previousAvatarPath: string | null }) {
  if (await holdWrite('profile-picture', null)) return { success: false as const, error: 'update_failed' };
  window.profileWorld.row.avatar_path = input.avatarPath;
  return { success: true as const, avatarPath: input.avatarPath };
}

export async function removeProfileAvatar() {
  if (await holdWrite('profile-picture-removal', null))
    return { success: false as const, error: 'update_failed' };
  window.profileWorld.row.avatar_path = null;
  return { success: true as const };
}

export function ProfileSettingsContractFixture(): ReactElement {
  const [hidden, setHidden] = useState(false);
  const [initialProfile, setInitialProfile] = useState(() =>
    window.profileWithoutServerRead
      ? { failed: true as const, id: PERSON }
      : {
          id: PERSON,
          firstName: 'Mara',
          lastName: 'Muster',
          email: 'mara@example.com',
          avatarPath: null,
          avatarUrl: null,
        },
  );
  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={[
          {
            orgId: ORGANIZATION,
            name: 'Haustechnik Sonnenberg GmbH',
            uniqueCode: ORGANIZATION,
            role: 'employee',
            joinedAt: '2026-09-01T00:00:00Z',
          },
        ]}
        initialActiveOrgId={ORGANIZATION}
        initialActiveOrgCookieNeedsSync={false}
      >
        <Button
          type="button"
          onClick={() => setInitialProfile({ failed: true, id: window.profileWorld.row.id })}
        >
          Profil nicht verfügbar
        </Button>
        <Button type="button" onClick={() => setHidden(!hidden)}>
          Seite wechseln
        </Button>
        <UserProfileProvider initialProfile={initialProfile}>
          <Activity mode={hidden ? 'hidden' : 'visible'}>
            <main>
              <ProfileSettings />
            </main>
          </Activity>
        </UserProfileProvider>
      </OrganizationProvider>
    </BannerProvider>
  );
}
