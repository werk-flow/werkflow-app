import {
  AccessibilityInfo,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  useColorScheme,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import logoDark from '../../assets/logo-dark.png';
import logoLight from '../../assets/logo-light.png';
import { RetryBanner } from '@/components/retry-banner';
import { useSignInForm } from '@/components/sign-in-form';
import { Button } from '@/components/ui/button';
import { Heading, Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { END_REASONS, WIPE_FAILED } from '@/messages';
import { signIn, wipe } from '@/session/phone-session';
import type { EndReason } from '@/session/session';
import { APP_VARIANTS } from '@/variant';

const FORGOT_PASSWORD_URL = new URL('/forgot-password', APP_VARIANTS[EMBEDDED_VARIANT].backendUrl).href;
const IMPRESSUM_URL = 'https://www.werk-flow.app/impressum';
const DATENSCHUTZ_URL = 'https://www.werk-flow.app/datenschutz';

/**
 * The web's sign-in page (app/(auth)/login/) without what creates an account. `reason` says why the app closed,
 * `wipeFailed` that the ended session still lies on the phone.
 */
export function SignInScreen({
  reason = null,
  wipeFailed = false,
}: {
  reason?: EndReason | null;
  wipeFailed?: boolean;
}) {
  const { top, bottom } = useSafeAreaInsets();
  const dark = useColorScheme() === 'dark';
  const { email, password, bind, busy, tried, failure, submit } = useSignInForm({
    signIn,
    announce: AccessibilityInfo.announceForAccessibility,
  });
  const notice = failure ?? (reason && !busy && !tried ? END_REASONS[reason] : null);
  return (
    // No header and no bar hold the phone's edges here, so the page itself ends before them.
    <View className="bg-background" style={[styles.edges, { paddingTop: top, paddingBottom: bottom }]}>
      <ScrollView
        testID="screen-anmelden"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.page}
      >
        <Image source={dark ? logoDark : logoLight} alt="WerkFlow" style={styles.logo} />
        <View className="rounded-lg border border-border bg-card" style={styles.card}>
          <View style={styles.intro}>
            <Heading size="page">Willkommen zurück</Heading>
            <Text tone="quiet">
              Melde dich mit deiner E-Mail-Adresse und deinem Passwort an, um auf deinen Arbeitsbereich
              zuzugreifen.
            </Text>
          </View>
          {wipeFailed && <RetryBanner tone="error" message={WIPE_FAILED} retry={wipe} />}
          <View style={styles.form}>
            <TextField
              ref={email}
              label="E-Mail"
              submit="next"
              onSubmit={() => password.current?.focus()}
              {...bind('email')}
            />
            <View>
              <TextField
                ref={password}
                label="Passwort"
                submit="go"
                onSubmit={() => void submit()}
                {...bind('password')}
              />
              <View style={styles.forgot}>
                <Button
                  variant="link"
                  align="right"
                  label="Passwort vergessen?"
                  onPress={() => void Linking.openURL(FORGOT_PASSWORD_URL)}
                />
              </View>
            </View>
            {notice && <Text tone="danger">{notice}</Text>}
            <Button
              label={busy ? 'Anmeldung läuft…' : 'Anmelden'}
              busy={busy}
              onPress={() => void submit()}
            />
          </View>
        </View>
        <View style={styles.legal}>
          <Button variant="link" label="Impressum" onPress={() => void Linking.openURL(IMPRESSUM_URL)} />
          <Button variant="link" label="Datenschutz" onPress={() => void Linking.openURL(DATENSCHUTZ_URL)} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  edges: { flex: 1 },
  page: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingTop: 48,
    paddingBottom: 24,
  },
  logo: { width: 182, height: 40, marginBottom: 32 },
  // The web's `max-w-md`, for a phone held wide or a tablet.
  card: { width: '100%', maxWidth: 448, gap: 24, padding: 24 },
  intro: { gap: 8 },
  form: { gap: 16 },
  // The link takes 48 points to the touch, but stands as near to the button as on the web.
  forgot: { alignSelf: 'flex-end', marginBottom: -14, marginRight: -8 },
  legal: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
});
