import { EmptyState } from '@/components/ui/empty-state';

/** What the section says where this deployment offers no wholesaler. */
export const NO_WHOLESALERS = {
  title: 'Noch keine Großhändler verfügbar',
  reason: 'WerkFlow schaltet Großhändler einzeln frei, und für deine Organisation ist noch keiner dabei.',
  nextStep: 'Sobald deiner dabei ist, richtest du hier den Zugang ein.',
} as const;

/**
 * The „Großhändler“ section where this deployment offers no wholesaler, for Admin and Büro. Its own
 * module: the Admin's form and its server actions stay out of the settings loading screen.
 */
export function NoWholesalers() {
  return <EmptyState {...NO_WHOLESALERS} />;
}
