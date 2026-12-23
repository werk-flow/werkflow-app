import { useCSSVariable } from 'uniwind';

/** The current value of a colour role, for a native part that takes a colour but no class name. */
export function useRoleColor(role: string): string {
  const value = useCSSVariable(`--color-${role}`);
  if (typeof value !== 'string') throw new Error(`packages/design-tokens holds no colour role "${role}".`);
  return value;
}
