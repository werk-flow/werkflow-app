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
  initialProfile?: UserProfile | null;
};

export function UserProfileProvider({ children, initialProfile = null }: UserProfileProviderProps) {
  const [profile, setProfile] = useState<UserProfile | null>(initialProfile);
  // `useClientRead` does not fit: a save waits for `refreshProfile`, and its `reload` cannot be awaited.
  const [read, setRead] = useState({ loading: initialProfile === null, failed: false });
  const hydratedRef = useRef(false);

  // A new server profile is adopted during render, never in an effect
  // (realtime-and-caching checklist).
  const [adoptedProfile, setAdoptedProfile] = useState(initialProfile);
  if (initialProfile !== adoptedProfile) {
    setAdoptedProfile(initialProfile);
    if (initialProfile !== null) {
      setProfile(initialProfile);
      setRead((current) => ({ ...current, failed: false }));
    }
  }

  // Self-hydration: fetch profile client-side when no server data was provided
  useEffect(() => {
    if (hydratedRef.current || initialProfile !== null) return;
    hydratedRef.current = true;
    void refreshProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one self-hydration on mount, guarded by hydratedRef
  }, []);

  // Fetch profile from Supabase (client-side)
  const refreshProfile = useCallback(async () => {
    // A failure stays on screen until its retry answers.
    setRead((current) => ({ ...current, loading: true }));
    let failed = false;
    try {
      const supabase = createSupabaseBrowserClient();
      const {
        data: { user },
        error: identityError,
      } = await supabase.auth.getUser();

      // A check that could not complete is a failed read, not a signed-out person.
      if (identityError && !isRejectedIdentity(identityError)) throw identityError;
      if (!user || !user.email) {
        setProfile(null);
        return;
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('id, first_name, last_name, avatar_path')
        .eq('id', user.id)
        .single();

      if (error) throw error;

      setProfile({
        id: data.id,
        firstName: data.first_name,
        lastName: data.last_name,
        email: user.email,
        avatarPath: data.avatar_path,
        avatarUrl: getProfileAvatarUrl(data.avatar_path),
      });
    } catch (error) {
      // Einstellungen → Profil offers the retry; every other consumer keeps its name fallback.
      logError('user_profile.read_failed', error);
      failed = true;
    } finally {
      setRead({ loading: false, failed });
    }
  }, []);

  const value = useMemo<UserProfileContextValue>(
    () => ({
      profile,
      isLoading: read.loading,
      readFailed: read.failed,
      refreshProfile,
    }),
    [profile, read, refreshProfile],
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
