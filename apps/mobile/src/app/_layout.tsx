import '../global.css';
// global.css imports the same file. This import tells CI that the app holds the package, so a
// change of a colour builds and drives the app (lib/testing/selection/device-selection.ts).
import '@werkflow/design-tokens/tokens.css';
import { NavigationBar } from 'expo-navigation-bar';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { TabSlot, useTabsWithTriggers } from 'expo-router/ui';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { KeyboardAvoidingView, Platform, useColorScheme } from 'react-native';
import { PhoneBar } from '@/components/phone-bar';
import { SignInScreen } from '@/components/sign-in-screen';
import { DESTINATIONS } from '@/destinations';
import { useRoleColor } from '@/role-color';
import { useSessionLifecycle, useSessionState } from '@/session/phone-session';

// Keep the native mark until the gate has a screen to draw, even on a slow key store.
void SplashScreen.preventAutoHideAsync();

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

/** The open destination, each with its own stack and its place in it, over the bar. */
function SignedInApp() {
  const { NavigationContent } = useTabsWithTriggers({ triggers: DESTINATIONS });
  return (
    <NavigationContent>
      <TabSlot />
      <PhoneBar />
    </NavigationContent>
  );
}

/**
 * The gate: without a session no screen exists, so no link and no back button leads into the app.
 * After a sign-in it opens with the server's first answer, after a start with the kept session.
 */
function Gate() {
  const session = useSessionState();
  const loading = session.status === 'loading';
  useEffect(() => {
    if (!loading) SplashScreen.hide();
  }, [loading]);
  if (loading) return null;
  if (session.status === 'signedOut')
    return <SignInScreen reason={session.reason} wipeFailed={session.wipeFailed} />;
  return session.check === 'entering' ? <SignInScreen /> : <SignedInApp />;
}

/** The app's frame. */
export default function RootLayout() {
  useSessionLifecycle();
  const session = useSessionState();
  const hasBar = session.status === 'signedIn' && session.check !== 'entering';
  return (
    <ThemeProvider value={useNavigationTheme()}>
      <StatusBar style="auto" />
      {/* The bar's dark colour lies behind Android's buttons in both themes. Without the bar they stand
          on the page's own ground. Before Android 10 only a call at run time turns them light. */}
      <NavigationBar style={hasBar ? 'light' : 'auto'} />
      {/* Android draws the app behind the keyboard. iOS moves the field itself (components/ui/screen.tsx). */}
      <KeyboardAvoidingView
        className="flex-1 bg-background"
        behavior="padding"
        enabled={Platform.OS === 'android'}
      >
        <Gate />
      </KeyboardAvoidingView>
    </ThemeProvider>
  );
}
