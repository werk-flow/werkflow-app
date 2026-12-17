import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';

/** An organization without a WerkFlow subscription yet, such as a pilot organization. */
export function BillingNoSubscription() {
  return (
    <EmptyState
      title="Noch kein Abo"
      reason="Deine Organisation nutzt WerkFlow ohne Abo. Mit einem Abo findest du hier deine Rechnungen, die nächste Zahlung und die Kündigung."
      action={
        <Button variant="outline" asChild>
          <Link href="/upgrade">Abo abschließen</Link>
        </Button>
      }
    />
  );
}
