// The employee's vacation request under contract, with the field sizes of the
// field worker's phone. Its save waits at the write gate.
import { useState } from 'react';
import { OwnVacationRequestDialog } from '@/components/zeiterfassung/vacation-section-request-dialog';
import { Button } from '@/components/ui/button';
import { holdWrite } from './held-write-boundary';

type VacationActions = typeof import('@/lib/vacation/actions');

export async function createVacationRequest(
  ...[input]: Parameters<VacationActions['createVacationRequest']>
): ReturnType<VacationActions['createVacationRequest']> {
  const refusal = await holdWrite('vacation-request', input);
  if (refusal) return { success: false, error: refusal };
  throw new Error('No contract accepts a vacation request.');
}

export function VacationRequestContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <main data-field-worker="">
      <h1>Komponentenverträge</h1>
      <Button type="button" onClick={() => setOpen(true)}>
        Urlaubsantrag öffnen
      </Button>
      {open && <OwnVacationRequestDialog hasEntitlement={false} onClose={() => setOpen(false)} />}
    </main>
  );
}
