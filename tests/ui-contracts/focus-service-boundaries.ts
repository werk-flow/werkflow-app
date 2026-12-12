// The real profile card renders against a fixed account, without network or sign-in.
export function useUserProfile() {
  return {
    profile: { firstName: 'Mara', lastName: 'Muster', email: 'mara@example.invalid', avatarUrl: null },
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
