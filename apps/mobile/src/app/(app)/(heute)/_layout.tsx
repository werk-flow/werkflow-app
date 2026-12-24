import { Stack } from 'expo-router';
import { STACK_OPTIONS } from '@/components/screen-header';

export default function HeuteStack() {
  return (
    <Stack screenOptions={STACK_OPTIONS}>
      <Stack.Screen name="index" options={{ title: 'Heute' }} />
    </Stack>
  );
}
