import { NavigationBar } from 'expo-navigation-bar';
import { TabSlot, useTabsWithTriggers } from 'expo-router/ui';
import { PhoneBar } from '@/components/phone-bar';
import { DESTINATIONS } from '@/destinations';

/** The open destination, each with its own stack and its place in it, over the bar. */
export default function Destinations() {
  const { NavigationContent } = useTabsWithTriggers({ triggers: DESTINATIONS });
  return (
    <NavigationContent>
      {/* The bar's dark colour lies behind Android's buttons in both themes. */}
      <NavigationBar style="light" />
      <TabSlot />
      <PhoneBar />
    </NavigationContent>
  );
}
