'use client';

import type { ActionFailure } from '@/lib/action-result';
import type { ReactElement } from 'react';

import { ClientSelectWithCreate } from '@/components/auftraege/shared/client-select-with-create';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { parseIsoLocalDate } from '@/lib/utils';
import {
  useMaintenanceCoverageForm,
  type MaintenanceCoverageCreated,
  type MaintenanceCoveragePrefill,
} from './use-maintenance-coverage-form';

/** The values the workspace can show for a coverage before the server confirms it. */
export type MaintenanceCoveragePendingDraft = {
  kind: 'coverage';
  id: string;
  clientName: string;
  /** Null: the contract covers every Einsatzort of its customer. */
  siteName: string | null;
  reference: string | null;
};

export type MaintenanceCoverageCreateSubmission = {
  draft: MaintenanceCoveragePendingDraft;
  /** Never rejects; a failure carries the German message for the caller's banner. */
  result: Promise<{ success: true } | (ActionFailure & { message: string })>;
};

type CoverageForm = ReturnType<typeof useMaintenanceCoverageForm>;

const ALL_SITES_LABEL = 'Alle Einsatzorte des Kunden';

/** The customer, then one of its active sites or none: a contract for every Einsatzort of the customer. */
function CoverageAssignmentFields({ form }: { form: CoverageForm }): ReactElement {
  const { clientId, setClientId, siteId, setSiteId, client, clientOption, clientError } = form;
  return (
    <>
      <Field label="Kunde" htmlFor="coverage-client" required error={clientError}>
        <ClientSelectWithCreate
          value={clientId}
          onValueChange={(value) => {
            setClientId(value);
            setSiteId('');
          }}
        />
      </Field>
      <Field label="Einsatzort" htmlFor="coverage-site">
        <SearchableSelect
          value={siteId}
          onChange={setSiteId}
          options={(client?.sites ?? [])
            .filter((site) => site.isActive || site.id === siteId)
            .map((site) => ({ value: site.id, label: site.name, description: site.address }))}
          disabled={!clientId}
          loading={clientOption.loading}
          loadFailure={clientOption.loadFailure}
          placeholder={ALL_SITES_LABEL}
          searchPlaceholder="Einsatzort suchen…"
          emptyMessage="Kein Einsatzort gefunden"
          allowNone
          noneLabel={ALL_SITES_LABEL}
        />
      </Field>
    </>
  );
}

function CoverageDateFields({ form }: { form: CoverageForm }): ReactElement {
  const { validFrom, setValidFrom, validUntil, setValidUntil, noticeDate, setNoticeDate } = form;
  const { renewalDate, setRenewalDate, reviewDueDate, setReviewDueDate } = form;
  return (
    <>
      <Field label="Gültig ab" htmlFor="coverage-valid-from">
        <DatePicker
          ariaLabel="Gültig ab"
          value={parseIsoLocalDate(validFrom)}
          onChange={(value) => setValidFrom(value ? formatBerlinLocalDate(value) : '')}
        />
      </Field>
      <Field label="Gültig bis" htmlFor="coverage-valid-until">
        <DatePicker
          ariaLabel="Gültig bis"
          value={parseIsoLocalDate(validUntil)}
          onChange={(value) => setValidUntil(value ? formatBerlinLocalDate(value) : '')}
        />
      </Field>
      <Field label="Kündigungsfrist prüfen am" htmlFor="coverage-notice">
        <DatePicker
          ariaLabel="Kündigungsfrist prüfen am"
          value={parseIsoLocalDate(noticeDate)}
          onChange={(value) => setNoticeDate(value ? formatBerlinLocalDate(value) : '')}
        />
      </Field>
      <Field label="Verlängerung am" htmlFor="coverage-renewal">
        <DatePicker
          ariaLabel="Verlängerung am"
          value={parseIsoLocalDate(renewalDate)}
          onChange={(value) => setRenewalDate(value ? formatBerlinLocalDate(value) : '')}
        />
      </Field>
      <Field label="Interne Wiedervorlage" htmlFor="coverage-review" className="sm:col-span-2">
        <DatePicker
          ariaLabel="Interne Wiedervorlage"
          value={parseIsoLocalDate(reviewDueDate)}
          onChange={(value) => setReviewDueDate(value ? formatBerlinLocalDate(value) : '')}
        />
      </Field>
    </>
  );
}

function CoverageStatusField({ form }: { form: CoverageForm }): ReactElement {
  return (
    <Field label="Status" htmlFor="coverage-status" className="sm:col-span-2">
      <Select
        value={form.status}
        onValueChange={(value) => {
          if (value === 'active' || value === 'terminated') form.setStatus(value);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="active">Aktiv</SelectItem>
          <SelectItem value="terminated">Beendet</SelectItem>
        </SelectContent>
      </Select>
    </Field>
  );
}

export function MaintenanceCoverageDialog({
  open,
  onOpenChange,
  onSubmitted,
  prefill,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Create from the workspace (feedback canon): the dialog closes at once and
   * the caller renders the pending row until `result` settles.
   */
  onSubmitted?: (submission: MaintenanceCoverageCreateSubmission) => void;
  /** The values the form starts with, such as those of the contract a replacement renews. */
  prefill?: MaintenanceCoveragePrefill;
  /** The next step once the server saved the contract, in place of closing the dialog. */
  onCreated?: (coverage: MaintenanceCoverageCreated) => void;
}): ReactElement {
  const form = useMaintenanceCoverageForm({ onOpenChange, onSubmitted, prefill, onCreated });
  const { reference, setReference, description, setDescription, operationalNote, setOperationalNote } = form;
  const { error, isPending, submit } = form;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={isPending}>
      <DialogContent size="2xl">
        <DialogHeader>
          <DialogTitle>Wartungsvertrag erfassen</DialogTitle>
          <DialogDescription>
            Halte nur sichere Vertrags- und Fristdaten fest. Eine Verknüpfung bedeutet keine automatische
            Aussage über Kosten oder Gewährleistung.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!isPending) submit();
          }}
          noValidate
          className="flex min-h-0 flex-1 flex-col gap-4"
        >
          <DialogBody>
            <div className="grid gap-4 py-2 sm:grid-cols-2">
              <CoverageAssignmentFields form={form} />
              <Field
                label="Vertragsnummer im Altsystem (optional)"
                htmlFor="coverage-reference"
                className="sm:col-span-2"
              >
                <Input value={reference} onChange={(event) => setReference(event.target.value)} />
              </Field>
              <Field label="Beschreibung (optional)" htmlFor="coverage-description" className="sm:col-span-2">
                <Textarea value={description} onChange={(event) => setDescription(event.target.value)} />
              </Field>
              <CoverageStatusField form={form} />
              <CoverageDateFields form={form} />
              <Field label="Operativer Hinweis" htmlFor="coverage-note" className="sm:col-span-2">
                <Textarea
                  value={operationalNote}
                  onChange={(event) => setOperationalNote(event.target.value)}
                  placeholder="Nur bestätigte Hinweise, keine vermutete Kostenübernahme"
                />
              </Field>
            </div>
            <ErrorText>{error}</ErrorText>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Abbrechen
            </Button>
            <Button pending={isPending} type="submit" disabled={isPending}>
              Vertrag speichern
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
