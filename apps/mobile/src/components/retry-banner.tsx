import { useState, type ComponentProps } from 'react';
import { Banner } from '@/components/ui/banner';

/** A Banner whose step tries again what failed, or does what `label` names, and is busy until that ended. `waits` holds it back. */
export function RetryBanner({
  retry,
  label = 'Erneut versuchen',
  waits = false,
  ...banner
}: Pick<ComponentProps<typeof Banner>, 'tone' | 'message'> & {
  retry: () => Promise<void>;
  label?: string;
  waits?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    await retry();
    setBusy(false);
  };
  return <Banner {...banner} action={{ label, busy: busy || waits, onPress: () => void run() }} />;
}
