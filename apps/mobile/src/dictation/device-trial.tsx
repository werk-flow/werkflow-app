// Standalone Release only. The trial has its own application ID to preserve WerkFlow Dev.
// The Router entry would import the session and start store maintenance before the first render.
import '../global.css';
import { registerRootComponent, requireNativeModule } from 'expo';
import { applicationId } from 'expo-application';
import { NavigationBar } from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StandaloneScreen } from '@/components/standalone-screen';
import { Button } from '@/components/ui/button';
import { Heading, Text } from '@/components/ui/text';
import { runGermanModelTrial } from './model-trial.fixture';

if (applicationId !== 'app.werkflow.mobile.trial707') {
  throw new Error('Diese Prüfung ist nur in der separaten Prüf-App verfügbar.');
}

type Verdict = Awaited<ReturnType<typeof runGermanModelTrial>>;
const verdicts: Record<Verdict, string> = {
  installed: 'Installiert',
  missing: 'Nicht installiert',
  unsupported: 'Nicht unterstützt',
  pending: 'Download steht aus oder läuft',
  indeterminate: 'Unklar – das Gerät kann die Installation nicht bestätigen.',
  error: 'Prüfung fehlgeschlagen. Versuch es noch einmal.',
};

function DeviceTrial() {
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const pending = useRef<{ request: Promise<Verdict>; timer: ReturnType<typeof setTimeout> } | null>(null);

  const discard = useCallback(() => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
  }, []);

  const check = useCallback(() => {
    discard();
    const request = runGermanModelTrial(requireNativeModule);
    function finish(answer: Verdict) {
      if (pending.current?.request !== request) return;
      discard();
      setVerdict(answer);
      AccessibilityInfo.announceForAccessibility(verdicts[answer]);
    }
    // Give iOS the same five seconds as Android. A late reply cannot replace a retry.
    pending.current = { request, timer: setTimeout(() => finish('error'), 5000) };
    void request.then(finish);
  }, [discard]);

  useEffect(() => {
    if (AppState.currentState === 'active') check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
      else {
        discard();
        setVerdict(null);
      }
    });
    return () => {
      discard();
      subscription.remove();
    };
  }, [check, discard]);

  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <NavigationBar style="auto" />
      <StandaloneScreen testID="screen-sprachmodell">
        <View className="gap-4 rounded-lg border border-border bg-card p-4">
          <Heading size="page">Deutsches Offline-Sprachmodell</Heading>
          <Text weight="semibold">{verdict ? verdicts[verdict] : 'Wird geprüft …'}</Text>
          <Text tone="quiet">
            Diese Prüfung nutzt kein Mikrofon und lädt nichts herunter. Wenn du aus den Einstellungen
            zurückkommst, prüfen wir erneut.
          </Text>
          <Button
            label="Erneut prüfen"
            busy={!verdict}
            onPress={() => {
              setVerdict(null);
              check();
            }}
          />
        </View>
      </StandaloneScreen>
    </SafeAreaProvider>
  );
}

registerRootComponent(DeviceTrial);
