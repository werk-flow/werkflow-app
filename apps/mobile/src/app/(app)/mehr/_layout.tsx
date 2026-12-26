import { Stack } from 'expo-router';
import { STACK_OPTIONS } from '@/components/screen-header';
import { ACCOUNT_TITLE, CORRECTION_TITLE, ENTRIES_TITLE } from '@/own-time-messages';

/** A link into the closed app opens its screen over Mehr's start, so there is a way back. */
export const unstable_settings = { anchor: 'index' };

export default function MehrStack() {
  return (
    <Stack screenOptions={STACK_OPTIONS}>
      <Stack.Screen name="index" options={{ title: 'Mehr' }} />
      <Stack.Screen name="zeiteintraege" options={{ title: ENTRIES_TITLE }} />
      <Stack.Screen name="zeitkorrektur" options={{ title: CORRECTION_TITLE }} />
      <Stack.Screen name="zeitkonto" options={{ title: ACCOUNT_TITLE }} />
      <Stack.Screen name="profil" options={{ title: 'Profil' }} />
      <Stack.Screen name="organisation" options={{ title: 'Organisation wählen' }} />
      <Stack.Screen name="uebergeben" options={{ title: 'Gerät übergeben' }} />
      <Stack.Screen name="ueber" options={{ title: 'Über WerkFlow' }} />
    </Stack>
  );
}
