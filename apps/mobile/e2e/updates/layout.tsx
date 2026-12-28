import { nativeBuildVersion } from 'expo-application';
import { useUpdates } from 'expo-updates';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import RootLayout from '@/app/_layout.tsx';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { useMe, useUnsentTime } from '@/session/phone-session';
import { APP_VARIANTS } from '@/variant';

export { unstable_settings } from '@/app/_layout.tsx';

// Only the disposable test checkout installs this Android layout. Metro inlines the marker separately
// in the installed code and the export. Neither the server nor Expo's manifest chooses its value.
const bundle = process.env.EXPO_PUBLIC_PROOF_BUNDLE;
if (EMBEDDED_VARIANT !== 'test' || !bundle) throw new Error('Expected the update test app.');

export default function UpdateProof() {
  const me = useMe();
  const { view, answeredAt, failed } = useUnsentTime();
  const { currentlyRunning, isStartupProcedureRunning, downloadedUpdate } = useUpdates();
  const [receipt, setReceipt] = useState('');
  const report = JSON.stringify({
    build: nativeBuildVersion,
    bundle,
    embedded: currentlyRunning.isEmbeddedLaunch,
    emergency: currentlyRunning.isEmergencyLaunch,
    next: downloadedUpdate?.type ?? 'none',
    taps:
      view?.events.map(({ operationId, action, selection, capturedAt }) => ({
        actorUserId: me?.userId,
        organizationId: me?.organizationId,
        operationId,
        action,
        selection,
        capturedAt,
      })) ?? [],
  });
  // Wait for Expo's startup procedure, including its background download, and the phone's own read.
  useEffect(() => {
    if (isStartupProcedureRunning || answeredAt === null || failed) return;
    let active = true;
    void fetch(`${APP_VARIANTS.test.backendUrl}/proof`, { method: 'POST', body: report })
      .then((response) => response.text())
      .then((name) => {
        if (active) setReceipt(name);
      });
    return () => {
      active = false;
    };
  }, [report, isStartupProcedureRunning, answeredAt, failed]);

  return (
    <View className="flex-1" testID={receipt}>
      <RootLayout />
    </View>
  );
}
