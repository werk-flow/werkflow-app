import type { UseTabsWithTriggersOptions } from 'expo-router/ui';

export type Destination = 'heute' | 'zeit' | 'mehr';

/** The app's root destinations. The first opens on start and is where Android's back button ends. */
export const DESTINATIONS: (UseTabsWithTriggersOptions['triggers'][number] & { name: Destination })[] = [
  { type: 'internal', name: 'heute', href: '/' },
  { type: 'internal', name: 'zeit', href: '/zeit' },
  { type: 'internal', name: 'mehr', href: '/mehr' },
];
