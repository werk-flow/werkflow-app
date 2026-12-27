'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { isRejectedIdentity } from '@/lib/auth/identity-errors';
import { logError } from '@/lib/logging';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { getProfileAvatarUrl } from '@/lib/profile-avatar';
import type { UserProfile } from '@/lib/profile-reference';

// Types
export type UserProfileContextValue = {
  profile: UserProfile | null;
  isLoading: boolean;
  /** A new shell read supersedes retries of the previous failure. */
  shellVersion: number;
  /** The last read failed. `profile` keeps what an earlier read gave, or null. */
  readFailed: boolean;
  /** Never throws: a failed read shows in `readFailed`. */
  refreshProfile: () => Promise<void>;
};

// Context
const UserProfileContext = createContext<UserProfileContextValue | null>(null);

// Provider props
type UserProfileProviderProps = {
  children: ReactNode;
  /** Each failed read identifies the account whose profile the shell could not load. */
  initialProfile?: UserProfile | { failed: true; id: string } | null;
};

async function readProfile(onIdentity: (id: string) => void): Promise<UserProfile | null> {
  const supabase = createSupabaseBrowserClient();
  const {
    data: { user },
    error: identityError,
  } = await supabase.auth.getUser();
  if (identityError && !isRejectedIdentity(identityError)) throw identityError;
  if (!user || !user.email) return null;
  onIdentity(user.id);

  const { data, error } = await supabase
    .from('profiles')
    .select('id, first_name, last_name, avatar_path')
    .eq('id', user.id)
    .single();
  if (error) throw error;

  return {
    id: data.id,
    firstName: data.first_name,
    lastName: data.last_name,
    email: user.email,
    avatarPath: data.avatar_path,
    avatarUrl: getProfileAvatarUrl(data.avatar_path),
  };
}

type ProfileRead = {
  profile: UserProfile | null;
  failed: boolean;
  request: symbol | null;
};

export function UserProfileProvider({ children, initialProfile: result = null }: UserProfileProviderProps) {
  const initialProfile = result && 'failed' in result ? null : result;
  const [read, setRead] = useState<ProfileRead>(() => ({
    profile: initialProfile,
    failed: false,
    request: initialProfile === null ? Symbol() : null,
  }));
  const [shell, setShell] = useState({ result, version: 0 });
  if (result !== shell.result) {
    // The latest server read supersedes any browser read, including when the shell lost its profile.
    setShell({ result, version: shell.version + 1 });
    const retained = read.profile?.id === result?.id ? read.profile : null;
    setRead({ profile: initialProfile ?? retained, failed: initialProfile === null, request: null });
  }

  // A save awaits its refresh. Only the newest request may replace the profile or settle its loading state.
  const load = useCallback(async (request: symbol) => {
    try {
      const profile = await readProfile((id) => {
        // Once the account changes, its predecessor's draft must disappear even if the row never arrives.
        setRead((current) =>
          current.request === request && current.profile && current.profile.id !== id
            ? { profile: null, failed: false, request }
            : current,
        );
      });
      setRead((current) =>
        current.request === request ? { profile, failed: false, request: null } : current,
      );
    } catch (error) {
      logError('user_profile.read_failed', error);
      setRead((current) =>
        current.request === request ? { ...current, failed: true, request: null } : current,
      );
    }
  }, []);

  const refreshProfile = useCallback(() => {
    const request = Symbol();
    setRead((current) => ({ ...current, request }));
    return load(request);
  }, [load]);

  // A missing initial server result already has a pending read in the first render.
  const hydrate = useRef(read.request);
  useEffect(() => {
    if (!hydrate.current) return;
    void load(hydrate.current);
    hydrate.current = null;
  }, [load]);

  const value = useMemo<UserProfileContextValue>(
    () => ({
      profile: read.profile,
      isLoading: read.request !== null,
      shellVersion: shell.version,
      readFailed: read.failed,
      refreshProfile,
    }),
    [read, refreshProfile, shell.version],
  );

  return <UserProfileContext.Provider value={value}>{children}</UserProfileContext.Provider>;
}

// Hook
export function useUserProfile() {
  const context = useContext(UserProfileContext);
  if (!context) {
    throw new Error('useUserProfile must be used within a UserProfileProvider');
  }
  return context;
}
