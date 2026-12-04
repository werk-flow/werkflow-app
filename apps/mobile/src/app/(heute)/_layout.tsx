import { Stack } from 'expo-router';

export default function HeuteStack() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'Heute' }} />
    </Stack>
  );
}
