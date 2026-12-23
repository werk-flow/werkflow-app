import '../global.css';
// global.css imports the same file. This import tells CI that the app holds the package, so a
// change of a colour builds and drives the app (lib/testing/selection/device-selection.ts).
import '@werkflow/design-tokens/tokens.css';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { StatusBar } from 'expo-status-bar';
import { Platform, useColorScheme } from 'react-native';
import { useRoleColor } from '@/role-color';

/** What the navigation draws itself: headers, the screens' ground and the back button. */
function useNavigationTheme() {
  const base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme;
  const colors = {
    primary: useRoleColor('primary-text'),
    background: useRoleColor('background'),
    card: useRoleColor('card'),
    text: useRoleColor('foreground'),
    border: useRoleColor('border'),
    notification: useRoleColor('destructive'),
  };
  return { ...base, colors };
}

// Three root destinations, each with its own stack (decision 0013, "Design"): the platform's own
// tab bar, so Android and iOS each navigate as their users expect.
export default function RootLayout() {
  const theme = useNavigationTheme();
  const resting = useRoleColor('muted-foreground');
  const selected = useRoleColor('primary-text');
  const indicator = useRoleColor('accent');
  const ripple = useRoleColor('muted');
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="auto" />
      <NativeTabs
        iconColor={{ default: resting, selected }}
        labelStyle={{ default: { color: resting }, selected: { color: selected } }}
        indicatorColor={indicator}
        rippleColor={ripple}
        // iOS keeps its own translucent bar. Android would take its colour from the wallpaper.
        {...(Platform.OS === 'android' && { backgroundColor: theme.colors.card })}
      >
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
