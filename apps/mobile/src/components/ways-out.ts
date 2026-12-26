import { Linking, Platform } from 'react-native';
import { tell } from '@/components/questions';
import { callFailed, routeFailed } from '@/heute-messages';
import { routeUrl } from '@/heute/visits';

// The ways from a visit into the phone's own apps. A phone without such an app says so, with what the
// person needs to go on by hand.

const open = (url: string, failed: { title: string; message: string }): void =>
  void Linking.openURL(url).catch(() => tell(failed));

export const openRoute = (address: string): void =>
  open(routeUrl(Platform.OS, address), routeFailed(address));
export const openCall = ({ url, number }: { url: string; number: string }): void =>
  open(url, callFailed(number));
