import { useState, type ComponentProps } from 'react';
import { Banner } from '@/components/ui/banner';

/** A Banner whose step tries again what failed, and is busy until that ended. */
export function RetryBanner({
  retry,
  ...banner
}: Pick<ComponentProps<typeof Banner>, 'tone' | 'message'> & { retry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    await retry();
    setBusy(false);
  };
  return <Banner {...banner} action={{ label: 'Erneut versuchen', busy, onPress: () => void run() }} />;
}
