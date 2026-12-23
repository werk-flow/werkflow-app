import { Stack } from 'expo-router';
import { STACK_OPTIONS } from '@/components/screen-header';

export default function ZeitStack() {
  return (
    <Stack screenOptions={STACK_OPTIONS}>
      <Stack.Screen name="index" options={{ title: 'Zeit' }} />
    </Stack>
  );
}
