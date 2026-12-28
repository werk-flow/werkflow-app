import { Linking, Platform } from 'react-native';
import { tell } from '@/components/questions';
import { callFailed, routeFailed } from '@/heute-messages';
import { routeUrl } from '@/heute/visits';

// The phone tells the person when it cannot open another app.

async function open(url: string, failed: { title: string; message: string }): Promise<void> {
  // Despite the void return type, iOS resolves false for a call on the simulator.
  const opened: unknown = await Linking.openURL(url).catch(() => false);
  if (opened === false) tell(failed);
}

export const openRoute = (address: string): void =>
  void open(routeUrl(Platform.OS, address), routeFailed(address));
export const openCall = ({ url, number }: { url: string; number: string }): void =>
  void open(url, callFailed(number));
export const openPage = (url: string): void =>
  void open(url, {
    title: 'Seite nicht geöffnet',
    message: 'Du kannst die Seite gerade nicht im Browser öffnen. Versuche es erneut.',
  });
