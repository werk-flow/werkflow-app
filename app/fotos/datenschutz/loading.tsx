import { PrivacyText } from './privacy-text';
import { ResponsibleBusinessLoading } from './responsible-business';

export default function PhotoPrivacyLoading() {
  return <PrivacyText business={<ResponsibleBusinessLoading />} />;
}
