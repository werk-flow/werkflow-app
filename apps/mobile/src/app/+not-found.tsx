import { Redirect } from 'expo-router';

/** Unknown links enter through the same gate as a link to „Heute“. */
export default function UnknownLink() {
  return <Redirect href="/" />;
}
