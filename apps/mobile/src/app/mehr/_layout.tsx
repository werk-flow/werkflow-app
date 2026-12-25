import { Stack } from 'expo-router';
import { STACK_OPTIONS } from '@/components/screen-header';

/** A link into the closed app opens its screen over Mehr's start, so there is a way back. */
export const unstable_settings = { anchor: 'index' };

export default function MehrStack() {
  return (
    <Stack screenOptions={STACK_OPTIONS}>
      <Stack.Screen name="index" options={{ title: 'Mehr' }} />
      <Stack.Screen name="profil" options={{ title: 'Profil' }} />
      <Stack.Screen name="organisation" options={{ title: 'Organisation wählen' }} />
      <Stack.Screen name="uebergeben" options={{ title: 'Gerät übergeben' }} />
      <Stack.Screen name="ueber" options={{ title: 'Über WerkFlow' }} />
    </Stack>
  );
}
