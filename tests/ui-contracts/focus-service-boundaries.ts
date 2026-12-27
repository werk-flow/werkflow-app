declare global {
  interface Window {
    sidebarWithoutName?: boolean;
  }
}

// The real profile card renders against a fixed account, without network or sign-in.
export function useUserProfile() {
  const name = window.sidebarWithoutName
    ? { firstName: null, lastName: null }
    : { firstName: 'Mara', lastName: 'Muster' };
  return {
    profile: { ...name, email: 'mara@example.invalid', avatarUrl: null },
    isLoading: false,
  };
}
export function useSignOut() {
  return { isSigningOut: false, signOut: async () => undefined };
}
export function usePathname() {
  return '/';
}
export function useRouter() {
  return { push: () => undefined };
}
