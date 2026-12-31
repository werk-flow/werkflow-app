import '../global.css';
// global.css imports the same file. This import tells CI that the app holds the package, so a
// change of a colour builds and drives the app (lib/testing/selection/device-selection.ts).
import '@werkflow/design-tokens/tokens.css';
import { NavigationBar } from 'expo-navigation-bar';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { KeyboardAvoidingView, Platform, useColorScheme } from 'react-native';
import { SignInScreen } from '@/components/sign-in-screen';
import { StandaloneScreen } from '@/components/standalone-screen';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { returnToWorker, useInterruptedReview, useReviewOpen } from '@/components/worker-feedback';
import { RETURN_PHONE } from '@/decision-messages';
import { UpdateScreen } from '@/components/update-screen';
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

/** A link to the clock into the closed app opens it over „Heute“. */
export const unstable_settings = { anchor: '(app)' };

/** The destinations, and the clock as the phone's own sheet over whichever of them is open. */
function SignedInApp() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(app)" />
      <Stack.Screen name="+not-found" />
      <Stack.Screen
        name="uhr"
        options={{
          presentation: 'formSheet',
          sheetAllowedDetents: [0.65, 1],
          sheetGrabberVisible: true,
          sheetCornerRadius: 16,
        }}
      />
    </Stack>
  );
}

/**
 * The gate: without a session no screen exists, so no link and no back button leads into the app.
 * After a sign-in it opens with the server's first answer, after a start with the kept session. An app
 * the server no longer answers has none either, until an answer accepts it again.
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
  if (session.check === 'entering') return <SignInScreen />;
  return session.check === 'outdated' ? <UpdateScreen /> : <SignedInApp />;
}

/** The app's frame. */
export default function RootLayout() {
  useSessionLifecycle();
  const session = useSessionState();
  const isClockOpen = usePathname() === '/uhr';
  const isOpen =
    session.status === 'signedIn' && session.check !== 'entering' && session.check !== 'outdated';
  const isWithCustomer = useReviewOpen();
  const hasBar = isOpen && !isClockOpen && !isWithCustomer;
  const interrupted = useInterruptedReview();
  return (
    <ThemeProvider value={useNavigationTheme()}>
      <StatusBar style="auto" />
      {/* The bar's dark colour lies behind Android's buttons in both themes. Without the bar, over the
          clock's sheet and on the customer's pages, they stand on the page's own ground. Before Android 10
          only a call at run time turns them light. */}
      <NavigationBar style={hasBar ? 'light' : 'auto'} />
      {/* Android draws the app behind the keyboard. iOS moves the field itself (components/ui/screen.tsx). */}
      <KeyboardAvoidingView
        className="flex-1 bg-background"
        behavior="padding"
        enabled={Platform.OS === 'android'}
      >
        {interrupted ? (
          <StandaloneScreen testID="screen-zurueckgeben">
            <Text>{RETURN_PHONE}</Text>
            <Button label="Weiter" onPress={returnToWorker} />
          </StandaloneScreen>
        ) : (
          <Gate />
        )}
      </KeyboardAvoidingView>
    </ThemeProvider>
  );
}
