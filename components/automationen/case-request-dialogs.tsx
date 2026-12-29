'use client';

import { useEffect, useRef } from 'react';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import type { IssuedPhotoLink } from '@/lib/photo-cases/actions';
import type { FurtherRequest } from '@/lib/photo-cases/case-page';
import { WANTED_TEXT_LIMIT } from '@/lib/photo-cases/further-request';
import type { PhotoCaseListEntry } from '@/lib/photo-cases/list-page';
import { PHOTO_CASE_REFUSALS } from '@/lib/photo-cases/messages';
import { useMissing, WANTED_FIELD, type PhotoLinkStep } from './photo-link-dialog';
import { PhotoLinkShare } from './photo-link-share';

export function WithdrawRequestDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Anforderung zurücknehmen?"
      description="Der Link funktioniert dann nicht mehr. Fotos, die der Kunde noch nicht abgeschickt hat, werden gelöscht. Was er vorher abgeschickt hat, bleibt."
      confirmLabel="Zurücknehmen"
      closesAtOnce
      onConfirm={onConfirm}
    />
  );
}

/** „Noch etwas anfordern“: what the customer of a sent case should still send. */
export function AskCustomerDialog({
  organizationId,
  caseId,
  missing,
  askable,
  open,
  onOpenChange,
  onIssued,
}: {
  organizationId: string;
  caseId: string;
  missing: FurtherRequest | null;
  /** False once somebody else ended the Anfrage: the typed text stays, and nothing can be asked any more. */
  askable: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onIssued: (link: IssuedPhotoLink) => void;
}) {
  const form = useMissing(organizationId, caseId, missing, onIssued);
  // The refusal alone is enough: the refresh that brings the ended Anfrage may fail.
  const ended = (!askable || form.refusedAsEnded) && !form.isPending;
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Noch etwas anfordern"
      description="Der Kunde bekommt einen neuen Link. Dort sieht er deinen Text und kann Fotos und eine Nachricht schicken."
      state={
        ended
          ? {
              kind: 'ready',
              content: (
                <div className="grid gap-4 text-sm">
                  <ErrorText>{PHOTO_CASE_REFUSALS.photo_case_not_open}</ErrorText>
                  <p className="whitespace-pre-wrap wrap-anywhere">{form.wanted}</p>
                </div>
              ),
            }
          : {
              kind: 'form',
              form: {
                kind: 'ready',
                onSubmit: form.submit,
                submit: { label: 'Link erstellen', pending: form.isPending },
                error: form.failure,
                sections: [
                  {
                    fields: (
                      <Field
                        density="form"
                        label="Was fehlt noch?"
                        htmlFor={WANTED_FIELD}
                        required
                        error={form.error}
                        description={form.replacedWords}
                      >
                        <Textarea
                          value={form.wanted}
                          maxLength={WANTED_TEXT_LIMIT}
                          placeholder="Zum Beispiel: ein Foto vom Typenschild der Heizung"
                          disabled={form.isPending}
                          onChange={(event) => form.change(event.target.value)}
                        />
                      </Field>
                    ),
                  },
                ],
              },
            }
      }
    />
  );
}

/** A further link on its way, its failure, or a link to hand on. */
export function PhotoLinkDialog({
  step,
  open,
  onOpenChange,
  onRetry,
}: {
  step: Exclude<PhotoLinkStep, { kind: 'form' }>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRetry: (entry: PhotoCaseListEntry) => void;
}) {
  const whatsApp = useRef<HTMLAnchorElement>(null);
  // A reminder replaces the loading state inside an already open dialog.
  useEffect(() => {
    if (step.kind === 'issued') whatsApp.current?.focus({ preventScroll: true });
  }, [step.kind]);
  const name = step.kind === 'issued' ? step.customerName : step.entry.customerName;
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title={`Link für ${name}`}
      description="WerkFlow verschickt nichts. Du schickst die Nachricht selbst."
      state={
        step.kind === 'issued'
          ? {
              kind: 'ready',
              content: (
                <PhotoLinkShare whatsAppRef={whatsApp} link={step.link} customerPhone={step.customerPhone} />
              ),
            }
          : step.kind === 'failed'
            ? {
                kind: 'failed',
                message: 'Der Link konnte nicht erstellt werden',
                ...(step.error && { detail: step.error }),
                retry: () => onRetry(step.entry),
              }
            : { kind: 'loading' }
      }
    />
  );
}
