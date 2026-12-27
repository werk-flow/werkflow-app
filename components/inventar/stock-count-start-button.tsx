import { useState, type ComponentProps, type ReactElement } from 'react';
import { useRouter } from 'next/navigation';

import type { Section } from '@/components/shared/section';
import { ErrorText } from '@/components/ui/error-text';
import { untilPageLeaves, useServerAction } from '@/hooks/use-server-action';
import { startInventoryStockCount } from '@/lib/inventory/stock-count-actions';
import type { InventoryLocation } from '@/lib/inventory/types';
import { describeFailure } from '@werkflow/copy/action-messages';
import { COUNT_STOCK } from './inventory-parts';

/** „Zählen“ in the heading of a Lager: opens its open count, or starts one, and says why it could not. */
export function useStockCountStartButton({ id: locationId, name }: InventoryLocation): {
  button: NonNullable<ComponentProps<typeof Section>['action']>;
  error: ReactElement;
} {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const start = useServerAction(async () => {
    const result = await startInventoryStockCount({ locationId }).catch(() => null);
    if (!result?.success) return result;
    router.push(`/inventar/zaehlung/${result.countId}`);
    return untilPageLeaves();
  });
  return {
    button: {
      ...COUNT_STOCK,
      name: `${name} zählen`,
      pending: start.isPending,
      onClick: () =>
        void start
          .run()
          .then((result) =>
            setError(
              describeFailure(
                result?.error ?? '',
                { location_not_found: 'Dieses Lager ist archiviert.' },
                'Die Zählung konnte nicht geöffnet werden. Bitte versuche es erneut.',
              ),
            ),
          ),
    },
    error: <ErrorText>{error}</ErrorText>,
  };
}
