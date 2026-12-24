import { Stack } from 'expo-router';
import { STACK_OPTIONS } from '@/components/screen-header';
import { FINISH_VISIT } from '@/outcome-messages';
import { REPORT_TITLE } from '@/report-messages';

/** A link into the closed app opens its Einsatz over „Heute“, so there is a way back. */
export const unstable_settings = { anchor: 'index' };

export default function HeuteStack() {
  return (
    <Stack screenOptions={STACK_OPTIONS}>
      <Stack.Screen name="index" options={{ title: 'Heute' }} />
      <Stack.Screen name="einsatz/[jobId]" options={{ title: 'Einsatz' }} />
      <Stack.Screen name="einsatz/arbeitsnachweis/[jobId]" options={{ title: REPORT_TITLE }} />
      <Stack.Screen name="einsatz/material" options={{ title: 'Material' }} />
      <Stack.Screen name="einsatz/abschluss/[jobId]" options={{ title: FINISH_VISIT }} />
    </Stack>
  );
}
