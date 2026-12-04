import { Stack } from 'expo-router';

export default function ZeitStack() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'Zeit' }} />
    </Stack>
  );
}
