import type { Metadata } from 'next';

import { CustomerPage } from './customer-page';

// A messenger's preview shows these words, and a search engine none. The page is the same for everyone: its
// link's secret stands after the `#`, which no server receives. proxy.ts never runs on it.
export const metadata: Metadata = {
  title: 'Angaben vor unserem Besuch',
  description: 'Schicken Sie Ihrem Handwerksbetrieb vor dem Besuch ein paar Angaben.',
  robots: { index: false, follow: false },
};

export default function PhotoPage() {
  return <CustomerPage />;
}
