import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

// Three root destinations, each with its own stack (decision 0013, "Design"): the platform's own
// tab bar, so Android and iOS each navigate as their users expect.
export default function RootLayout() {
  const scheme = useColorScheme();
  return (
    <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
      <StatusBar style="auto" />
      <NativeTabs>
        <NativeTabs.Trigger name="(heute)">
          <NativeTabs.Trigger.Label>Heute</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="sun.max" md="today" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="zeit">
          <NativeTabs.Trigger.Label>Zeit</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="clock" md="schedule" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="mehr">
          <NativeTabs.Trigger.Label>Mehr</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="ellipsis.circle" md="more_horiz" />
        </NativeTabs.Trigger>
      </NativeTabs>
    </ThemeProvider>
  );
}
