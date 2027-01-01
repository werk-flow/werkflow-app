'use client';

import { createContext, useContext } from 'react';
import type { UserProfile } from '@/lib/profile-reference';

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

export const UserProfileContext = createContext<UserProfileContextValue | null>(null);

export function useUserProfile() {
  const context = useContext(UserProfileContext);
  if (!context) {
    throw new Error('useUserProfile must be used within a UserProfileProvider');
  }
  return context;
}
