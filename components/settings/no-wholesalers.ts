// What the „Großhändler“ section says without wholesalers to show, for Admin and Büro. Its own module: the
// Admin's form and its server actions stay out of the settings loading screen.

/** This deployment offers no wholesaler. */
export const NO_WHOLESALERS = {
  title: 'Noch keine Großhändler verfügbar',
  reason: 'WerkFlow schaltet Großhändler einzeln frei, und für deine Organisation ist noch keiner dabei.',
  nextStep: 'Sobald deiner dabei ist, richtest du hier den Zugang ein.',
} as const;

export const WHOLESALERS_NOT_LOADED = {
  kind: 'failed',
  message: 'Großhändler-Zugänge nicht geladen',
} as const;
