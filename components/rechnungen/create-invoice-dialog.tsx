'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import {
  ClientSelectWithCreate,
  type ClientSelectItem,
} from '@/components/auftraege/shared/client-select-with-create';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { useRecordNavigation } from '@/components/shared/record-navigation';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { createInvoice } from '@/lib/invoices/actions';
import {
  INSTALMENT_WORK_KINDS,
  INVOICE_KIND_LABELS,
  INVOICE_KINDS,
  INVOICE_WORK_KINDS,
  INVOICE_WORK_LABELS,
  invoiceKindSchema,
  invoiceWorkKindSchema,
  billsWorkChain,
  invoiceDraftTitle,
  type InvoiceKind,
  type InvoiceWorkKind,
} from '@/lib/invoices/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { INVOICE_FAILURE_MESSAGES } from './invoice-failure-messages';

const KIND_FIELD = 'invoice-kind';
const CLIENT_FIELD = 'invoice-client';
const WORK_KIND_FIELD = 'invoice-work-kind';
const WORK_FIELD = 'invoice-work';
const NO_WORK = 'keine';
const SAVE_FAILED = 'Die Rechnung konnte nicht angelegt werden. Bitte versuche es erneut.';

const OPTION_KIND: Record<InvoiceWorkKind, 'jobs' | 'projects' | 'service-cases'> = {
  job: 'jobs',
  project: 'projects',
  service_case: 'service-cases',
};

type Form = {
  kind: InvoiceKind;
  client: ClientSelectItem | null;
  workKind: InvoiceWorkKind | null;
  workId: string;
};

/** An instalment and a Schlussrechnung bill one Auftrag or Projekt: no Servicefall and never none. */
const takesWork = (kind: InvoiceKind, workKind: InvoiceWorkKind): boolean =>
  !billsWorkChain(kind) || INSTALMENT_WORK_KINDS.some((instalmentWork) => instalmentWork === workKind);

/** What a page's „Rechnung erstellen“ fills in: its customer and, on a work's page, that work. */
export type InvoicePreset = {
  client: ClientSelectItem;
  work: { kind: InvoiceWorkKind; id: string } | null;
};

function formErrors(form: Form): Record<string, string | undefined> {
  return {
    [CLIENT_FIELD]: form.client ? undefined : 'Wähle den Kunden.',
    [WORK_KIND_FIELD]:
      billsWorkChain(form.kind) && !form.workKind
        ? `Eine ${INVOICE_KIND_LABELS[form.kind]} gehört zu einem Auftrag oder Projekt. Wähle eins.`
        : undefined,
    [WORK_FIELD]:
      form.workKind && !form.workId
        ? billsWorkChain(form.kind)
          ? `Wähle ${form.workKind === 'project' ? 'das Projekt' : 'den Auftrag'}.`
          : 'Wähle aus, wofür die Rechnung ist, oder „Ohne Bezug“.'
        : undefined,
  };
}

/**
 * „Rechnung erstellen“: the customer, the kind, and one of its jobs, projects
 * or Servicefälle, optional for a plain Rechnung and a job or project for an
 * instalment. The draft opens on its own page, where lines and terms are
 * filled in. A press repeated after a lost answer sends the same key and
 * opens the first draft.
 */
export function CreateInvoiceDialog({ onClose, preset }: { onClose: () => void; preset?: InvoicePreset }) {
  const router = useRouter();
  const remember = useRecordNavigation();
  // A changed form gets a new key: only a repeat of the same press answers with the first draft.
  const [attemptKey, setAttemptKey] = useState(() => crypto.randomUUID());
  const [form, setFormState] = useState<Form>({
    kind: 'rechnung',
    client: preset?.client ?? null,
    workKind: preset?.work?.kind ?? null,
    workId: preset?.work?.id ?? '',
  });
  const setForm = (next: Form) => {
    setFormState(next);
    setAttemptKey(crypto.randomUUID());
  };
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending: pending } = usePendingTask();
  const errors = formErrors(form);

  const submit = () => {
    setAttempted(true);
    if (focusFirstInvalidField(errors) || !form.client) return;
    const clientId = form.client.id;
    const work = form.workKind && form.workId ? { kind: form.workKind, id: form.workId } : null;
    void run(async () => {
      setError(null);
      const result = await createInvoice({ attemptKey, clientId, work, kind: form.kind }).catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, INVOICE_FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED);
        return;
      }
      const href = `/rechnungen/${result.invoiceId}`;
      remember?.(href, invoiceDraftTitle(form.kind), 'form');
      router.push(href);
      return untilPageLeaves();
    });
  };

  const shownErrors = attempted ? errors : {};
  return (
    <DialogLayout
      open
      size="form"
      onOpenChange={(open) => !open && onClose()}
      title="Rechnung erstellen"
      description="Die Rechnung startet als Entwurf. Den Rechnungsempfänger übernimmt sie aus dem gewählten Auftrag, Projekt oder Servicefall, sonst ist es der Kunde."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: submit,
          submit: { label: 'Rechnung erstellen', pending },
          error,
          sections: [
            {
              fields: (
                <>
                  <ClientField
                    form={form}
                    onChange={setForm}
                    error={shownErrors[CLIENT_FIELD]}
                    disabled={pending}
                  />
                  <InvoiceKindAndWorkFields
                    form={form}
                    onChange={setForm}
                    errors={{ kind: shownErrors[WORK_KIND_FIELD], work: shownErrors[WORK_FIELD] }}
                    disabled={pending}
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

/** „Kunde“: a new customer clears the work of the earlier one. */
function ClientField({
  form,
  onChange,
  error,
  disabled,
}: {
  form: Form;
  onChange: (form: Form) => void;
  error: string | undefined;
  disabled: boolean;
}) {
  return (
    <Field density="form" label="Kunde" htmlFor={CLIENT_FIELD} required error={error}>
      <ClientSelectWithCreate
        id={CLIENT_FIELD}
        value={form.client?.id ?? ''}
        selectedClient={form.client}
        onValueChange={(_value, client) =>
          onChange({ ...form, client, workId: client?.id === form.client?.id ? form.workId : '' })
        }
        disabled={disabled}
      />
    </Field>
  );
}

/** „Art“: the kind; an instalment keeps only a chosen Auftrag or Projekt. */
function KindField({
  form,
  onChange,
  disabled,
}: {
  form: Form;
  onChange: (form: Form) => void;
  disabled: boolean;
}) {
  return (
    <Field density="form" label="Art" htmlFor={KIND_FIELD} required>
      <Select
        value={form.kind}
        onValueChange={(value) => {
          const kind = invoiceKindSchema.safeParse(value).data ?? 'rechnung';
          const keepsWork = form.workKind !== null && takesWork(kind, form.workKind);
          onChange({
            ...form,
            kind,
            workKind: keepsWork ? form.workKind : null,
            workId: keepsWork ? form.workId : '',
          });
        }}
        disabled={disabled}
      >
        <SelectTrigger id={KIND_FIELD} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {INVOICE_KINDS.map((kind) => (
            <SelectItem key={kind} value={kind}>
              {INVOICE_KIND_LABELS[kind]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/**
 * „Abrechnen für“: none, or one job, project or Servicefall of the chosen
 * customer; for an instalment one job or project.
 */
function InvoiceKindAndWorkFields({
  form,
  onChange,
  errors,
  disabled,
}: {
  form: Form;
  onChange: (form: Form) => void;
  errors: { kind: string | undefined; work: string | undefined };
  disabled: boolean;
}) {
  const instalment = billsWorkChain(form.kind);
  const clientId = form.client?.id;
  const workSearch = useJobEntityOptions(
    { kind: OPTION_KIND[form.workKind ?? 'job'], purpose: 'invoice-work', ...(clientId ? { clientId } : {}) },
    form.workId ? [form.workId] : [],
  );
  // The project reader also offers projects without a customer, which no invoice of this customer bills.
  const workOptions = workSearch.options.filter((option) => option.clientId === clientId);
  return (
    <>
      <FormPair>
        <KindField form={form} onChange={onChange} disabled={disabled} />
        <Field
          density="form"
          label="Abrechnen für"
          htmlFor={WORK_KIND_FIELD}
          required={instalment}
          error={errors.kind}
        >
          <Select
            value={form.workKind ?? (instalment ? '' : NO_WORK)}
            onValueChange={(value) =>
              onChange({ ...form, workKind: invoiceWorkKindSchema.safeParse(value).data ?? null, workId: '' })
            }
            disabled={disabled || !form.client}
          >
            <SelectTrigger id={WORK_KIND_FIELD} className="w-full">
              <SelectValue placeholder="Auftrag oder Projekt wählen" />
            </SelectTrigger>
            <SelectContent>
              {!instalment && <SelectItem value={NO_WORK}>Ohne Bezug</SelectItem>}
              {INVOICE_WORK_KINDS.filter((kind) => takesWork(form.kind, kind)).map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {INVOICE_WORK_LABELS[kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </FormPair>
      {form.workKind && (
        <Field
          density="form"
          label={INVOICE_WORK_LABELS[form.workKind]}
          htmlFor={WORK_FIELD}
          required
          error={errors.work}
        >
          <SearchableSelect
            id={WORK_FIELD}
            value={form.workId}
            onChange={(workId) => onChange({ ...form, workId })}
            options={workOptions}
            onSearchChange={workSearch.onSearchChange}
            loading={workSearch.loading}
            loadFailure={workSearch.loadFailure}
            onLoadMore={workSearch.onLoadMore}
            disabled={disabled}
            placeholder={`${INVOICE_WORK_LABELS[form.workKind]} wählen`}
            searchPlaceholder="Suchen…"
            emptyMessage="Nichts gefunden"
          />
        </Field>
      )}
    </>
  );
}

/** The dialog behind a page's „Rechnung erstellen“, opened with that page's customer and work. */
export function PresetCreateInvoiceDialog({
  open,
  onOpenChange,
  preset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preset: InvoicePreset;
}) {
  return open ? <CreateInvoiceDialog onClose={() => onOpenChange(false)} preset={preset} /> : null;
}
