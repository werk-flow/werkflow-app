import { useState, type ComponentProps } from 'react';
import { Banner } from '@/components/ui/banner';

/** A Banner whose step tries again what failed, or does what `label` names, and is busy until that ended. */
export function RetryBanner({
  retry,
  label = 'Erneut versuchen',
  ...banner
}: Pick<ComponentProps<typeof Banner>, 'tone' | 'message'> & { retry: () => Promise<void>; label?: string }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    await retry();
    setBusy(false);
  };
  return <Banner {...banner} action={{ label, busy, onPress: () => void run() }} />;
}
