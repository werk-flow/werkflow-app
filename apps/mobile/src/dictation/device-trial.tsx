// Release only, APP_VARIANT=development ENTRY_FILE=src/dictation/device-trial.tsx.
// The Router entry would import the session and start store maintenance before the first render.
import '../global.css';
import { registerRootComponent, requireNativeModule } from 'expo';
import { NavigationBar } from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StandaloneScreen } from '@/components/standalone-screen';
import { Button } from '@/components/ui/button';
import { Heading, Text } from '@/components/ui/text';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { runGermanModelTrial } from './model-trial.fixture';

if (EMBEDDED_VARIANT !== 'development') throw new Error('Diese Prüfung ist nur für WerkFlow Dev verfügbar.');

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
  const latest = useRef<Promise<Verdict> | null>(null);

  function check() {
    const request = runGermanModelTrial(requireNativeModule);
    latest.current = request;
    void request.then((answer) => {
      if (request !== latest.current) return;
      setVerdict(answer);
      AccessibilityInfo.announceForAccessibility(verdicts[answer]);
    });
  }

  useEffect(() => {
    if (AppState.currentState === 'active') check();
    const subscription = AppState.addEventListener('change', (state) => {
      // A late answer from before Settings must never replace a fresh one.
      if (state === 'active') check();
      else {
        latest.current = null;
        setVerdict(null);
      }
    });
    return () => {
      latest.current = null;
      subscription.remove();
    };
  }, []);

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
