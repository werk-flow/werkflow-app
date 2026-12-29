import { STORAGE_FAILED } from '@/clock-messages';
import { announceToWorker } from '@/components/worker-feedback';
import { Keyboard, StyleSheet, View } from 'react-native';
import { LegalLinks } from '@/components/legal-links';
import { RetryBanner } from '@/components/retry-banner';
import { useSignInForm } from '@/components/sign-in-form';
import { StandaloneScreen } from '@/components/standalone-screen';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Heading, Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { openPage } from '@/components/ways-out';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { END_REASONS, unsentWorkNotice, WIPE_FAILED } from '@/messages';
import { signIn, useHeldWork, useOutdated, wipe } from '@/session/phone-session';
import type { EndReason } from '@/session/session';
import { APP_VARIANTS } from '@/variant';

const FORGOT_PASSWORD_URL = new URL('/forgot-password', APP_VARIANTS[EMBEDDED_VARIANT].webUrl).href;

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
  const { held, failed, retry } = useHeldWork();
  const outdated = useOutdated();
  const { email, password, bind, busy, tried, failure, submit } = useSignInForm({
    signIn: (...values) => {
      Keyboard.dismiss();
      return signIn(...values);
    },
    announce: announceToWorker,
  });
  const notice = failure ?? (reason && !busy && !tried ? END_REASONS[reason] : null);
  return (
    <StandaloneScreen testID="screen-anmelden">
      <View className="rounded-lg border border-border bg-card" style={styles.card}>
        <View style={styles.intro}>
          <Heading size="page">Willkommen zurück</Heading>
          <Text tone="quiet">
            Melde dich mit deiner E-Mail-Adresse und deinem Passwort an, um auf deinen Arbeitsbereich
            zuzugreifen.
          </Text>
        </View>
        {wipeFailed && <RetryBanner tone="error" message={WIPE_FAILED} retry={wipe} />}
        {failed && <RetryBanner tone="error" message={STORAGE_FAILED} retry={retry} />}
        {held.length > 0 && <Banner tone="info" message={unsentWorkNotice(held, outdated)} />}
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
                onPress={() => openPage(FORGOT_PASSWORD_URL)}
              />
            </View>
          </View>
          {notice && <Text tone="danger">{notice}</Text>}
          <Button label={busy ? 'Anmeldung läuft…' : 'Anmelden'} busy={busy} onPress={() => void submit()} />
        </View>
      </View>
      <LegalLinks />
    </StandaloneScreen>
  );
}

const styles = StyleSheet.create({
  card: { gap: 24, padding: 24 },
  intro: { gap: 8 },
  form: { gap: 16 },
  // The link takes 48 points to the touch, but stands as near to the button as on the web.
  forgot: { alignSelf: 'flex-end', marginBottom: -14, marginRight: -8 },
});
