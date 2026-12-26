'use client';

import { usePageAction } from '@/components/shared/page-action';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { CreateRequestCustomerFields } from './create-request-customer-fields';
import { CreateRequestFurtherFields } from './create-request-further-fields';
import { RequestCallbackField } from './request-callback-field';
import { RequestTriageFields } from './request-triage-fields';
import { useCreateRequestForm } from './use-create-request-form';

type RequestAssigneeOption = {
  userId: string;
  name: string;
};

interface CreateRequestDialogProps {
  assignees: RequestAssigneeOption[];
  /** The capturing user, who owns the next step unless someone else is chosen. */
  currentUserId: string;
}

/** The list action and the empty state both open this dialog. */
export function CreateRequestDialog(props: CreateRequestDialogProps) {
  const { open, setOpen } = usePageAction();
  return open ? <RequestCaptureDialog {...props} onClose={() => setOpen(false)} /> : null;
}

/** Mounted for one opening, so each starts empty, with the current time and its own attempt key. */
function RequestCaptureDialog({
  assignees,
  currentUserId,
  onClose,
}: CreateRequestDialogProps & { onClose: () => void }) {
  const form = useCreateRequestForm(currentUserId, onClose);
  const { summary, setSummary, isLoading, summaryError, formError, handleSubmit } = form;

  return (
    <DialogLayout
      open
      size="form"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Neue Anfrage erfassen"
      description="Nur das Anliegen ist Pflicht. Alles Weitere kannst du später ergänzen."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: (event) => void handleSubmit(event),
          submit: { label: 'Anfrage erfassen', pending: isLoading, pendingLabel: 'Wird gespeichert…' },
          error: formError,
          sections: [
            {
              title: 'Eingang',
              fields: (
                <>
                  <Field
                    density="form"
                    label="Anliegen"
                    htmlFor="request-summary"
                    required
                    error={summaryError}
                  >
                    <Input
                      placeholder="z. B. Heizung fällt aus, kein Warmwasser"
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      disabled={isLoading}
                    />
                  </Field>

                  <RequestTriageFields idPrefix="request" form={form} />

                  <RequestCallbackField
                    idPrefix="request"
                    value={form.callbackDueAt}
                    onChange={form.setCallbackDueAt}
                    error={form.callbackDueAtError}
                    disabled={isLoading}
                  />
                </>
              ),
            },
            { title: 'Anrufer', fields: <CreateRequestCustomerFields form={form} /> },
            {
              title: 'Weitere Angaben',
              fields: <CreateRequestFurtherFields assignees={assignees} form={form} />,
            },
          ],
        },
      }}
    />
  );
}
