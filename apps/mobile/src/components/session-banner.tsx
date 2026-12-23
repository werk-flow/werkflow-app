import { StyleSheet, View } from 'react-native';
import { RetryBanner } from '@/components/retry-banner';
import { NO_ANSWER } from '@/messages';
import { checkAccess, useSessionState } from '@/session/phone-session';

/** Says that the server did not answer for the signed-in person, and asks it again. */
export function SessionBanner() {
  const session = useSessionState();
  if (session.status !== 'signedIn') return null;
  if (session.check !== 'offline' && session.check !== 'failed') return null;
  return (
    <View className="bg-background" style={styles.place}>
      <RetryBanner
        tone={session.check === 'offline' ? 'info' : 'error'}
        message={NO_ANSWER[session.check]}
        retry={checkAccess}
      />
    </View>
  );
}

const styles = StyleSheet.create({ place: { paddingHorizontal: 16, paddingTop: 12 } });
