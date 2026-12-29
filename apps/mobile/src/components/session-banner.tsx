import { StyleSheet, View } from 'react-native';
import { RetryBanner } from '@/components/retry-banner';
import { NO_ANSWER } from '@/messages';
import { checkAccess, useSessionState } from '@/session/phone-session';

/** That the server did not answer for the signed-in person; null while it does. */
export function useSessionNotice() {
  const session = useSessionState();
  if (session.status !== 'signedIn') return null;
  if (session.check !== 'offline' && session.check !== 'failed') return null;
  return { tone: session.check === 'offline' ? 'info' : 'error', message: NO_ANSWER[session.check] } as const;
}

/** Says so, and asks the server again. */
export function SessionBanner() {
  const notice = useSessionNotice();
  if (!notice) return null;
  return (
    <View className="bg-background" style={styles.place}>
      <RetryBanner {...notice} retry={checkAccess} />
    </View>
  );
}

const styles = StyleSheet.create({ place: { paddingHorizontal: 16, paddingTop: 12 } });
