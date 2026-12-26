import type { Metadata } from 'next';

import { PrivacyText } from './privacy-text';
import { ResponsibleBusiness } from './responsible-business';

export const metadata: Metadata = { title: 'Datenschutz', robots: { index: false, follow: false } };

export default function PhotoPrivacyPage() {
  return <PrivacyText business={<ResponsibleBusiness />} />;
}
