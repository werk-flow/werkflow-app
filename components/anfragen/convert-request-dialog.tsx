'use client';

import { ArrowRightLeft } from 'lucide-react';

import { WorkTemplatePicker } from '@/components/arbeitsvorlagen/work-template-picker';
import type { ClientSelectItem } from '@/components/auftraege/shared/client-select-with-create';
import { QualificationWarningDialog } from '@/components/auftraege/shared/qualification-warning-dialog';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PageTabs } from '@/components/ui/page-tabs';
import { Textarea } from '@/components/ui/textarea';
import type { ClientRequest } from '@/lib/requests/types';
import { ConvertRequestCustomerFields } from './convert-request-customer-fields';
import { ConvertRequestJobFields } from './convert-request-job-fields';
import {
  useConvertRequestForm,
  type ConversionTarget,
  type ConvertRequestForm,
} from './use-convert-request-form';

interface ConvertRequestDialogProps {
  request: ClientRequest;
  /** The request's customer as the page shows it. */
  requestClient: ClientSelectItem | null;
  /** The request's work site as one address line, null without a site. */
  requestSiteAddress: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fires after the server confirmed; the page marks itself until refreshed props land. */
  onSaved: () => void;
}

const TARGETS = {
  job: { title: 'Auftrag', submit: 'In Auftrag umwandeln' },
  project: { title: 'Projekt', submit: 'In Projekt umwandeln' },
  offer: { title: 'Angebot', submit: 'In Angebot umwandeln' },
} as const;
const TARGET_TABS: { value: ConversionTarget; label: string }[] = [
  { value: 'job', label: TARGETS.job.title },
  { value: 'project', label: TARGETS.project.title },
  { value: 'offer', label: TARGETS.offer.title },
];

/** What the new work is: its number, title, description and template. An offer takes only the title. */
function ConvertRequestTargetFields({ form }: { form: ConvertRequestForm }) {
  const { target, isLoading: disabled } = form;
  const title = (
    <Field
      density="form"
      label={target === 'project' ? 'Projektname' : 'Titel'}
      htmlFor="convert-title"
      required
      error={form.titleError}
      description={
        target === 'offer'
          ? 'Die Angebotsnummer wird automatisch vergeben, Gültigkeit und Texte kommen aus den Firmendaten.'
          : undefined
      }
    >
      <Input value={form.title} onChange={(event) => form.setTitle(event.target.value)} disabled={disabled} />
    </Field>
  );
  if (target === 'offer') return title;
  return (
    <>
      <FormPair>
        <Field
          density="form"
          label={target === 'job' ? 'Auftragsnummer' : 'Projektnummer'}
          htmlFor="convert-number"
          required={target === 'job'}
          error={form.numberError}
        >
          <Input
            value={form.number}
            onChange={(event) => form.setNumber(event.target.value)}
            disabled={disabled}
          />
        </Field>
        {title}
      </FormPair>
      <Field density="form" label="Beschreibung" htmlFor="convert-description">
        <Textarea
          value={form.description}
          onChange={(event) => form.setDescription(event.target.value)}
          disabled={disabled}
        />
      </Field>
      <WorkTemplatePicker
        density="form"
        targetType={target}
        value={form.templateVersionId}
        onChange={form.setTemplateVersionId}
        disabled={disabled}
      />
    </>
  );
}

// Deliberate once-only conversion: everything the request captured is
// prefilled and stays editable; nothing is scheduled or assigned implicitly.
export function ConvertRequestDialog({
  request,
  requestClient,
  requestSiteAddress,
  open,
  onOpenChange,
  onSaved,
}: ConvertRequestDialogProps) {
  const form = useConvertRequestForm({ request, requestSiteAddress, open, onOpenChange, onSaved });
  const { target, isLoading } = form;

  return (
    <>
      <DialogLayout
        open={open}
        onOpenChange={onOpenChange}
        size="form"
        workspace
        title="Anfrage umwandeln"
        description="Die Angaben aus der Anfrage sind übernommen und bleiben mit der Anfrage verknüpft. Eine Anfrage kann nur einmal umgewandelt werden."
        showDescriptionOnPhone
        state={{
          kind: 'form',
          tabs: (
            <PageTabs label="Umwandeln in" items={TARGET_TABS} value={target} onChange={form.setTarget} />
          ),
          form: {
            kind: 'ready',
            onSubmit: (event) => void form.handleSubmit(event),
            submit: { label: TARGETS[target].submit, icon: ArrowRightLeft, pending: isLoading },
            error: form.formError,
            sections: [
              {
                title: 'Kunde und Ort',
                fields: (
                  <ConvertRequestCustomerFields request={request} requestClient={requestClient} form={form} />
                ),
              },
              { title: TARGETS[target].title, fields: <ConvertRequestTargetFields form={form} /> },
              ...(target === 'job'
                ? [{ title: 'Planung', fields: <ConvertRequestJobFields form={form} /> }]
                : []),
            ],
          },
        }}
      />
      <QualificationWarningDialog
        evaluation={form.qualificationWarning}
        isSubmitting={isLoading}
        onCancel={() => form.setQualificationWarning(null)}
        onConfirm={(approval) => form.submitConversion(approval)}
      />
    </>
  );
}
