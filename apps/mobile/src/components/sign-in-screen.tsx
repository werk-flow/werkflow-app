import { z } from '@werkflow/contracts/zod';
import { useRef, useState } from 'react';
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
import { Button } from '@/components/ui/button';
import { Heading, Text } from '@/components/ui/text';
import { TextField, type TextFieldHandle } from '@/components/ui/text-field';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { EMAIL_INVALID, END_REASONS, PASSWORD_MISSING, SIGN_IN_FAILURES } from '@/messages';
import { signIn } from '@/session/phone-session';
import type { EndReason } from '@/session/session';
import { APP_VARIANTS } from '@/variant';

const signInSchema = z.object({
  email: z.string().trim().email(EMAIL_INVALID),
  password: z.string().min(1, PASSWORD_MISSING),
});

const FORGOT_PASSWORD_URL = new URL('/forgot-password', APP_VARIANTS[EMBEDDED_VARIANT].backendUrl).href;
const IMPRESSUM_URL = 'https://www.werk-flow.app/impressum';
const DATENSCHUTZ_URL = 'https://www.werk-flow.app/datenschutz';

/** The form's state: what is typed, its problems from the first try on, and the sign-in that runs. */
function useSignInForm() {
  const [values, setValues] = useState({ email: '', password: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const email = useRef<TextFieldHandle>(null);
  const password = useRef<TextFieldHandle>(null);

  /**
   * The text as the keyboard last sent it. Its button can come before the last letters are drawn, so
   * `submit` reads here: `values` would still lack them, and the form would refuse or send half a password.
   */
  const newest = useRef(values);

  const problems = signInSchema.safeParse(values).error;
  const problemOf = (field: keyof typeof values): string | undefined =>
    tried ? problems?.issues.find((issue) => issue.path[0] === field)?.message : undefined;

  async function submit(): Promise<void> {
    if (busy) return;
    setTried(true);
    setFailure(null);
    const checked = signInSchema.safeParse(newest.current);
    if (!checked.success) {
      const first = checked.error.issues[0]?.path[0] === 'email' ? email : password;
      first.current?.focus();
      return;
    }
    setBusy(true);
    const failed = await signIn(checked.data.email, checked.data.password);
    setBusy(false);
    if (!failed) {
      // Still here means: signed in, and the server refused the person. `reason` says so.
      setTried(false);
      return;
    }
    setFailure(SIGN_IN_FAILURES[failed]);
    AccessibilityInfo.announceForAccessibility(SIGN_IN_FAILURES[failed]);
  }
  const bind = (field: keyof typeof values) => ({
    kind: field,
    value: values[field],
    onChange: (value: string) => {
      newest.current = { ...newest.current, [field]: value };
      setValues(newest.current);
    },
    error: problemOf(field),
  });
  return { email, password, bind, busy, tried, failure, submit };
}

/** The web's sign-in page (app/(auth)/login/) without what creates an account. `reason` says why the app closed. */
export function SignInScreen({ reason }: { reason: EndReason | null }) {
  const { top, bottom } = useSafeAreaInsets();
  const dark = useColorScheme() === 'dark';
  const { email, password, bind, busy, tried, failure, submit } = useSignInForm();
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
