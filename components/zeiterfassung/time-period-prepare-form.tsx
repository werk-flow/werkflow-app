'use client';
import { useState } from 'react';
import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { prepareTimePeriod } from '@/lib/time-accounts/actions';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';

export function usePreparePeriod() {
  const { showBanner } = useBanner();
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(prepareTimePeriod);

  async function prepare(month: string, onSuccess: (periodId: string | null) => void) {
    setError(null);
    const formData = new FormData();
    formData.set('month', month);
    try {
      const result = await run(formData);
      if (!result.success) {
        setError(getTimeAccountFailureMessage('prepare', result.error));
        return;
      }
      showBanner({ variant: 'success', message: 'Die Periode ist vorbereitet.' });

      onSuccess(result.periodId);
    } catch {
      setError(getTimeAccountFailureMessage('prepare', 'prepare_failed'));
    }
  }
  return { prepare, error, setError, isPending };
}
