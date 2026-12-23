import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Banner } from '@/components/ui/banner';
import { NO_ANSWER } from '@/messages';
import { checkAccess, useSessionState } from '@/session/phone-session';

/** Says that the server did not answer for the signed-in person, and asks it again. */
export function SessionBanner() {
  const session = useSessionState();
  const [busy, setBusy] = useState(false);
  if (session.status !== 'signedIn') return null;
  if (session.check !== 'offline' && session.check !== 'failed') return null;
  const retry = async () => {
    setBusy(true);
    await checkAccess();
    setBusy(false);
  };
  return (
    <View className="bg-background" style={styles.place}>
      <Banner
        tone={session.check === 'offline' ? 'info' : 'error'}
        message={NO_ANSWER[session.check]}
        action={{ label: 'Erneut versuchen', busy, onPress: () => void retry() }}
      />
    </View>
  );
}

const styles = StyleSheet.create({ place: { paddingHorizontal: 16, paddingTop: 12 } });
