'use client';

import { useState, type ReactElement } from 'react';
import { useRouter } from 'next/navigation';
import { Wrench } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { createServiceCase } from '@/lib/service-cases/actions';
import { useAttemptKey } from './use-attempt-key';

const CONVERT_TO_SERVICE_ERROR_MESSAGES = {
  service_case_request_customer_site_required: 'Ordne der Anfrage zuerst einen Kunden und Einsatzort zu.',
  service_case_request_already_converted: 'Diese Anfrage wurde bereits umgewandelt.',
  service_case_equipment_mismatch:
    'Die Anlage der Anfrage ist nicht mehr aktiv. Entferne sie in der Anfrage und übernimm sie dann.',
} satisfies Record<string, string>;

export function ConvertRequestToServiceDialog({
  requestId,
  enabled,
}: {
  requestId: string;
  enabled: boolean;
}): ReactElement | null {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Stays true while the navigation to the new case is in flight, so a second
  // click cannot start a second conversion.
  const [hasConverted, setHasConverted] = useState(false);
  // One case under one key per opening: a retry after a lost answer returns that case.
  const serviceCase = useAttemptKey();
  const attempt = useAttemptKey();
  const { run, isPending } = useServerAction(async () => {
    setError(null);
    const result = await createServiceCase({
      serviceCaseId: serviceCase.attemptKey,
      idempotencyKey: attempt.attemptKey,
      sourceRequestId: requestId,
      chargeContext: 'unknown',
      equipmentIds: [],
    });
    if (!result.success) {
      setError(
        describeFailure(
          result.error,
          CONVERT_TO_SERVICE_ERROR_MESSAGES,
          'Die Anfrage konnte nicht als Servicefall übernommen werden.',
        ),
      );
      return;
    }
    setHasConverted(true);
    router.push(`/service/faelle/${result.serviceCase.case_number}`);
  });
  const isBusy = isPending || hasConverted;
  const openDialog = () => {
    serviceCase.renewAttemptKey();
    attempt.renewAttemptKey();
    setError(null);
    setOpen(true);
  };
  if (!enabled) return null;
  return (
    <>
      <Button type="button" size="sm" onClick={openDialog}>
        <Wrench className="size-4" />
        Als Servicefall übernehmen
      </Button>
      <Dialog open={open} onOpenChange={setOpen} pending={isBusy}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Anfrage als Servicefall übernehmen?</DialogTitle>
            <DialogDescription>
              Die ursprüngliche Kundenaussage, Dringlichkeit sowie Kunde, Ansprechpartner, Einsatzort und
              Anlage bleiben erhalten. Die Anfrage kann danach nicht nochmals umgewandelt werden.
            </DialogDescription>
          </DialogHeader>
          <ErrorText>{error}</ErrorText>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isBusy}>
              Abbrechen
            </Button>
            <Button pending={isBusy} type="button" onClick={() => void run()} disabled={isBusy}>
              {isBusy ? 'Übernimmt…' : 'Übernehmen'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
