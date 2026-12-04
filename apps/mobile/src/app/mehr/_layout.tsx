import { Stack } from 'expo-router';

export default function MehrStack() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'Mehr' }} />
      <Stack.Screen name="ueber" options={{ title: 'Über WerkFlow' }} />
    </Stack>
  );
}
