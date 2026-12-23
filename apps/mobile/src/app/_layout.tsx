import '../global.css';
// global.css imports the same file. This import tells CI that the app holds the package, so a
// change of a colour builds and drives the app (lib/testing/selection/device-selection.ts).
import '@werkflow/design-tokens/tokens.css';
import { NavigationBar } from 'expo-navigation-bar';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { TabSlot, useTabsWithTriggers } from 'expo-router/ui';
import { StatusBar } from 'expo-status-bar';
import { KeyboardAvoidingView, Platform, StyleSheet, useColorScheme } from 'react-native';
import { PhoneBar } from '@/components/phone-bar';
import { DESTINATIONS } from '@/destinations';
import { useRoleColor } from '@/role-color';

/** What the navigation draws itself: the screens' ground, also while one slides over another. */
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

/** The app's frame: the open destination, each with its own stack and its place in it, over the bar. */
export default function RootLayout() {
  const theme = useNavigationTheme();
  const { NavigationContent } = useTabsWithTriggers({ triggers: DESTINATIONS });
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="auto" />
      {/* The bar's dark colour lies behind Android's buttons in both themes. app.config.ts sets the
          same for the start; before Android 10 only a call at run time turns them light. */}
      <NavigationBar style="light" />
      {/* Android draws the app behind the keyboard. iOS moves the field itself (components/ui/screen.tsx). */}
      <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === 'android'} style={styles.frame}>
        <NavigationContent>
          <TabSlot />
          <PhoneBar />
        </NavigationContent>
      </KeyboardAvoidingView>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({ frame: { flex: 1 } });
