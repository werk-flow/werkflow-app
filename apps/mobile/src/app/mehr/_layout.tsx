import { Stack } from 'expo-router';

export default function MehrStack() {
  return (
    // iOS swipes back from anywhere on the screen, not only the edge (decision 0013).
    <Stack screenOptions={{ fullScreenGestureEnabled: true }}>
      <Stack.Screen name="index" options={{ title: 'Mehr' }} />
      <Stack.Screen name="ueber" options={{ title: 'Über WerkFlow' }} />
    </Stack>
  );
}
