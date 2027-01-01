'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { ClientRequest } from '@/lib/requests/types';
import { RequestCallbackField } from './request-callback-field';
import { RequestCallerFields } from './request-caller-fields';
import { RequestEquipmentField } from './request-equipment-field';
import { RequestFurtherFields } from './request-further-fields';
import { RequestTriageFields } from './request-triage-fields';
import { useEditRequestForm, type EditRequestForm } from './use-edit-request-form';

interface EditRequestDialogProps {
  request: ClientRequest;
  assigneeName: string | null;
  assignees: Array<{ userId: string; name: string }>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fires after the server confirmed; the page marks itself until refreshed props land. */
  onSaved: () => void;
}

/** What came in: the same fields in the same order as when the request is captured. */
function IntakeFields({ form }: { form: EditRequestForm }) {
  return (
    <>
      <Field
        density="form"
        label="Anliegen"
        htmlFor="edit-request-summary"
        required
        error={form.summaryError}
      >
        <Input
          value={form.summary}
          onChange={(event) => form.setSummary(event.target.value)}
          disabled={form.isLoading}
        />
      </Field>
      <RequestTriageFields idPrefix="edit-request" form={form} />
      <RequestCallbackField
        idPrefix="edit-request"
        value={form.callbackDueAt}
        onChange={form.setCallbackDueAt}
        error={form.callbackDueAtError}
        disabled={form.isLoading}
      />
    </>
  );
}

export function EditRequestDialog({
  request,
  assignees,
  assigneeName,
  open,
  onOpenChange,
  onSaved,
}: EditRequestDialogProps) {
  const form = useEditRequestForm({ request, open, onOpenChange, onSaved });
  const { clientId, siteId, callerPhone } = form.opening;
  // The customer changes on the page. Without one the captured caller is still open to corrections.
  const caller = (
    <div
      className="contents"
      onBlur={({ target }) => {
        // Formatting on blur must not erase a saved note like „unbekannt“.
        if (!(target instanceof HTMLInputElement) || target.type !== 'tel' || target.value) return;
        if (callerPhone && form.callerPhone === callerPhone) form.setCallerPhone(callerPhone);
      }}
    >
      <RequestCallerFields idPrefix="edit-request" form={form} />
    </div>
  );
  const equipment = clientId && siteId && (
    <RequestEquipmentField
      idPrefix="edit-request"
      clientId={clientId}
      siteId={siteId}
      value={form.equipmentId}
      onChange={form.setEquipmentId}
      disabled={form.isLoading}
    />
  );

  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      size="form"
      title="Anfrage bearbeiten"
      description="Änderungen werden im Verlauf der Anfrage festgehalten."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: (event) => void form.handleSubmit(event),
          submit: { label: 'Speichern', pending: form.isLoading, pendingLabel: 'Wird gespeichert…' },
          error: form.formError,
          sections: [
            { title: 'Eingang', fields: <IntakeFields form={form} /> },
            ...(clientId ? [] : [{ title: 'Anrufer', fields: caller }]),
            {
              title: 'Weitere Angaben',
              fields: (
                <>
                  {equipment}
                  <RequestFurtherFields
                    idPrefix="edit-request"
                    assignees={assignees}
                    assigneeLabel={
                      form.assignedTo === request.assignedTo ? (assigneeName ?? undefined) : undefined
                    }
                    form={form}
                  />
                </>
              ),
            },
          ],
        },
      }}
    />
  );
}
