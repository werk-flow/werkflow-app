'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardCheck } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { untilPageLeaves, useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { startInventoryStockCount } from '@/lib/inventory/stock-count-actions';

/** „Zählen“ on a Lager: opens its open count, or starts one. */
export function StockCountStartButton({
  locationId,
  locationName,
}: {
  locationId: string;
  locationName: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const start = useServerAction(async () => {
    const result = await startInventoryStockCount({ locationId }).catch(() => null);
    if (!result?.success) return result;
    router.push(`/inventar/zaehlung/${result.countId}`);
    return untilPageLeaves();
  });
  return (
    <div className="space-y-1">
      <Button
        variant="outline"
        size="sm"
        className="gap-2"
        aria-label={`${locationName} zählen`}
        pending={start.isPending}
        onClick={() =>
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
            )
        }
      >
        <ClipboardCheck className="size-4" />
        Zählen
      </Button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
