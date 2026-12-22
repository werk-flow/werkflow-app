import { Stack } from 'expo-router';
import { STACK_OPTIONS } from '@/components/screen-header';

export default function MehrStack() {
  return (
    <Stack screenOptions={STACK_OPTIONS}>
      <Stack.Screen name="index" options={{ title: 'Mehr' }} />
      <Stack.Screen name="ueber" options={{ title: 'Über WerkFlow' }} />
    </Stack>
  );
}
