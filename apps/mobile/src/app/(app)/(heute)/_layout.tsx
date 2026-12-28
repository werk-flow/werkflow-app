import { COMPARE } from '@/comparison-messages';
import { Stack } from 'expo-router';
import { View } from 'react-native';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { useHasOrganization, useSessionState } from '@/session/phone-session';
import { NOT_ON_PHONE, PACK_FAILED } from '@/visit-messages';
import { STACK_OPTIONS } from '@/components/screen-header';
import { FINISH_VISIT } from '@/outcome-messages';
import { REPORT_TITLE } from '@/report-messages';

/** A link into the closed app opens its Einsatz over „Heute“, so there is a way back. */
export const unstable_settings = { anchor: 'index' };

export default function HeuteStack() {
  const known = useHasOrganization();
  const session = useSessionState();
  const check = !known && session.status === 'signedIn' ? session.check : null;
  // SessionBanner retries the access check. A job cannot start either read until it has an organization.
  const unavailable = check === 'offline' ? NOT_ON_PHONE : check === 'failed' ? PACK_FAILED : null;
  return (
    <Stack
      screenOptions={STACK_OPTIONS}
      screenLayout={({ route, children }) =>
        unavailable && route.name.startsWith('einsatz/') ? (
          <Screen testID="screen-visit-unavailable">
            <View className="p-4">
              <Text tone="quiet">{unavailable}</Text>
            </View>
          </Screen>
        ) : (
          children
        )
      }
    >
      <Stack.Screen name="index" options={{ title: 'Heute' }} />
      <Stack.Screen name="einsatz/[jobId]" options={{ title: 'Einsatz' }} />
      <Stack.Screen name="einsatz/arbeitsnachweis/[jobId]" options={{ title: REPORT_TITLE }} />
      <Stack.Screen name="einsatz/vergleich/[reportId]" options={{ title: COMPARE }} />
      <Stack.Screen name="einsatz/material" options={{ title: 'Material' }} />
      <Stack.Screen name="einsatz/abschluss/[jobId]" options={{ title: FINISH_VISIT }} />
    </Stack>
  );
}
