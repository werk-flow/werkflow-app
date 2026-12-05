'use client';

import { CheckCircle2 } from 'lucide-react';
import { useRef, useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { FileInput } from '@/components/ui/file-input';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useHydrated } from '@/hooks/use-hydrated';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { formatAlternativeMark, formatEuroCents } from '@/lib/document-rendering/format';
import { stageDocumentUpload, type UploadFailureReason } from '@/lib/documents/upload-client';
import {
  acceptedScopeTotals,
  offerOptions,
  type OfferOption,
  type RevisionContent,
  type ScopeTotals,
} from '@/lib/offers/accepted-scope';
import { acceptOffer } from '@/lib/offers/decision-actions';
import {
  ACCEPTANCE_CHANNEL_LABELS,
  ACCEPTANCE_CHANNELS,
  type AcceptanceChannel,
  type OfferDetail,
  type OfferRevision,
} from '@/lib/offers/types';
import { ownWrites } from '@/lib/realtime/own-writes';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate, toLocalDateString } from '@/lib/utils';
import { DECISION_FAILED, DECISION_FAILURE_MESSAGES, OfferDraftClosingNote } from './offer-decision-reason';

const FIELD = {
  name: 'offer-accept-name',
  date: 'offer-accept-date',
  channel: 'offer-accept-channel',
  note: 'offer-accept-note',
  document: 'offer-accept-document',
} as const;

const DOCUMENT_FAILED = 'Die Datei konnte nicht hochgeladen werden. Versuche es erneut.';
const DOCUMENT_FAILURE_MESSAGES: Readonly<Partial<Record<UploadFailureReason, string>>> = {
  too_large: 'Die Datei ist größer als 50 MB. Wähle eine kleinere Datei.',
  empty: 'Die Datei ist leer. Wähle eine andere Datei.',
};
const ACCEPT_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  ...DECISION_FAILURE_MESSAGES,
  save_outcome_unknown: 'Die Annahme konnte nicht bestätigt werden. Versuche es erneut.',
  file_missing: DOCUMENT_FAILED,
  upload_failed: DOCUMENT_FAILED,
  file_empty: DOCUMENT_FAILURE_MESSAGES.empty ?? DOCUMENT_FAILED,
  file_too_large: DOCUMENT_FAILURE_MESSAGES.too_large ?? DOCUMENT_FAILED,
};

type AcceptableOffer = Pick<OfferDetail, 'id' | 'offerNumber' | 'version' | 'status'>;

/**
 * „Annahme erfassen“ of the newest sent revision: who accepted it, on which
 * day and how, with the chosen Bedarfs- and Alternativpositionen. The office
 * states what it observed; WerkFlow checks no signature. Once the page shows
 * the decision (`content` null) the trigger goes, but an open dialog stays on
 * the content it opened with until its Annahme has settled and its banner shows.
 */
export function AcceptOfferButton({
  offer,
  revision,
  content,
}: {
  offer: AcceptableOffer;
  revision: Pick<OfferRevision, 'revision' | 'sentOn' | 'validUntil'>;
  /** The revision's content while the customer's decision is open; null once it is decided. */
  content: RevisionContent | null;
}) {
  const hydrated = useHydrated();
  const [opened, setOpened] = useState<RevisionContent | null>(null);
  return (
    <>
      {content && (
        <Button type="button" disabled={!hydrated} onClick={() => setOpened(content)}>
          <CheckCircle2 className="size-4" />
          Annahme erfassen
        </Button>
      )}
      {opened && (
        <AcceptOfferDialog
          offer={offer}
          revision={revision}
          content={opened}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}

function optionLabel(option: OfferOption): string {
  const what =
    option.kind === 'bedarf'
      ? 'Bedarfsposition'
      : formatAlternativeMark({ number: option.replaces.number, differenceCents: option.differenceCents });
  return `${option.number} ${option.name} (${what}, ${formatEuroCents(option.amountCents)})`;
}

/** The choice after `option` is ticked or cleared: one Alternativposition per replaced Position. */
function toggled(
  options: readonly OfferOption[],
  chosen: readonly string[],
  option: OfferOption,
  on: boolean,
) {
  if (!on) return chosen.filter((number) => number !== option.number);
  const replaced = option.kind === 'alternative' ? option.replaces.number : null;
  const others = chosen.filter((number) => {
    const other = options.find((candidate) => candidate.number === number);
    return !(replaced && other?.kind === 'alternative' && other.replaces.number === replaced);
  });
  return [...others, option.number];
}

type Revision = Pick<OfferRevision, 'revision' | 'sentOn' | 'validUntil'>;
type AcceptanceForm = {
  name: string;
  acceptedOn: string;
  channel: AcceptanceChannel | null;
  chosen: string[];
  note: string;
  /** The signed copy or the customer's email; optional. */
  file: File | null;
};
type FieldErrors = {
  [Id in typeof FIELD.name | typeof FIELD.date | typeof FIELD.channel]?: string | undefined;
};

const KEEP_STAGED_UPLOAD_ERRORS = new Set(['save_outcome_unknown', 'unexpected_error', 'upload_failed']);

/** The form's values, its field errors once submitted, and the submit that records the Annahme. */
function useAcceptOffer(
  offer: AcceptableOffer,
  { revision, expectedVersion }: { revision: Revision; expectedVersion: number },
  onClose: () => void,
) {
  const { showBanner } = useBanner();
  const today = getBusinessTodayIso();
  // One key per pressed values: an unchanged press after a lost answer gets the first Annahme, and
  // corrected values are a new attempt, which a recorded Annahme refuses instead of answering.
  const attempt = usePayloadAttemptKey();
  const [form, setForm] = useState<AcceptanceForm>({
    name: '',
    acceptedOn: today,
    channel: null,
    chosen: [],
    note: '',
    file: null,
  });
  // The chosen file's bytes in storage: a retry after a lost answer sends the same upload, so its
  // values and key stay those of the first press. A refusal discards the upload on the server.
  const staged = useRef<{ file: File; documentId: string } | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  // The action's answer carries the page with the Annahme; the dialog stays pending until it is on screen.
  const settle = useSettleOnChange(offer.version);
  const { acceptedOn, channel } = form;
  const errors: FieldErrors = {
    [FIELD.name]: form.name.trim() ? undefined : 'Trag ein, wer angenommen hat.',
    [FIELD.date]: !acceptedOn
      ? 'Wähle den Tag der Annahme.'
      : acceptedOn > today
        ? 'Die Annahme kann nicht in der Zukunft liegen.'
        : acceptedOn < revision.sentOn
          ? `Revision ${revision.revision} wurde erst am ${formatGermanDate(revision.sentOn)} gesendet.`
          : undefined,
    [FIELD.channel]: channel ? undefined : 'Wähle, wie angenommen wurde.',
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (focusFirstInvalidField(errors) || !channel) return;
    void run(async () => {
      setError(null);
      const { file } = form;
      if (file && staged.current?.file !== file) {
        const upload = await stageDocumentUpload(file);
        if (!upload.success) {
          setError(describeFailure(upload.error, DOCUMENT_FAILURE_MESSAGES, DOCUMENT_FAILED));
          return;
        }
        staged.current = { file, documentId: upload.documentId };
      }
      const document =
        file && staged.current ? { documentId: staged.current.documentId, fileName: file.name } : null;
      const since = settle.markChange();
      const values = {
        offerId: offer.id,
        expectedVersion,
        revision: revision.revision,
        acceptedByName: form.name,
        acceptedOn,
        channel,
        note: form.note,
        chosenOptions: form.chosen,
        document,
      };
      const input = { ...values, attemptKey: attempt.keyFor(JSON.stringify(values)) };
      // Recorded, so this tab skips the Realtime echo of its own write (lib/realtime/own-writes.ts).
      const result = await ownWrites.track(acceptOffer(input)).catch(() => null);
      if (!result?.success) {
        if (result && !KEEP_STAGED_UPLOAD_ERRORS.has(result.error)) staged.current = null;
        setError(
          result ? describeFailure(result.error, ACCEPT_FAILURE_MESSAGES, DECISION_FAILED) : DECISION_FAILED,
        );
        return;
      }
      // A view that did not settle already says so; success shows only for a settled view.
      if (await settle.confirmChange(since))
        showBanner({ variant: 'success', message: `Die Annahme von ${offer.offerNumber} ist erfasst.` });
      onClose();
    });
  };
  const update = (patch: Partial<AcceptanceForm>) => setForm((current) => ({ ...current, ...patch }));
  return { form, update, errors: attempted ? errors : {}, error, isPending, submit };
}

function AcceptOfferDialog({
  offer,
  revision,
  content,
  onClose,
}: {
  offer: AcceptableOffer;
  revision: Revision;
  content: RevisionContent;
  onClose: () => void;
}) {
  // The revision, its content and the version the office opened the dialog on: a page refresh while
  // it is open never moves the choices to another revision; a changed offer refuses the Annahme.
  const [opened] = useState(() => ({ revision, content, expectedVersion: offer.version }));
  const { form, update, errors, error, isPending, submit } = useAcceptOffer(offer, opened, onClose);
  const options = offerOptions(opened.content);
  const totals = acceptedScopeTotals(opened.content, form.chosen);
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      pending={isPending}
    >
      <DialogContent size="lg">
        <form onSubmit={submit} className="contents" noValidate>
          <DialogHeader>
            <DialogTitle>Annahme von Revision {opened.revision.revision} erfassen</DialogTitle>
            <DialogDescription>
              Halte fest, wer {offer.offerNumber} wann und wie angenommen hat. Der angenommene Umfang wird
              danach nicht mehr geändert. WerkFlow prüft keine Unterschrift.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {offer.status === 'entwurf' && (
              <OfferDraftClosingNote>
                {`Revision ${opened.revision.revision + 1} ist noch ein Entwurf. Mit der Annahme von Revision ${opened.revision.revision} wird er geschlossen, und seine Änderungen werden nicht gesendet.`}
              </OfferDraftClosingNote>
            )}
            <AcceptanceFacts form={form} update={update} errors={errors} disabled={isPending} />
            {form.acceptedOn > opened.revision.validUntil && (
              <p className="text-sm text-muted-foreground">
                {`Revision ${opened.revision.revision} war nur bis ${formatGermanDate(opened.revision.validUntil)} gültig. Die Annahme wird trotzdem erfasst und als verspätet vermerkt.`}
              </p>
            )}
            {options.length > 0 && (
              <AcceptanceOptions
                options={options}
                chosen={form.chosen}
                disabled={isPending}
                onChange={(chosen) => update({ chosen })}
              />
            )}
            {totals && <ScopeTotalsLine totals={totals} />}
            <AcceptanceEvidence form={form} update={update} disabled={isPending} />
            <ErrorText>{error}</ErrorText>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
              Abbrechen
            </Button>
            <Button type="submit" pending={isPending} disabled={isPending}>
              Annahme erfassen
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Who accepted, on which day and how. */
function AcceptanceFacts({
  form,
  update,
  errors,
  disabled,
}: {
  form: AcceptanceForm;
  update: (patch: Partial<AcceptanceForm>) => void;
  errors: FieldErrors;
  /** While the Annahme is sent, so what the server records stays what the office sees. */
  disabled: boolean;
}) {
  return (
    <>
      <Field label="Angenommen von" htmlFor={FIELD.name} required error={errors[FIELD.name]}>
        <Input
          id={FIELD.name}
          value={form.name}
          maxLength={200}
          disabled={disabled}
          onChange={(event) => update({ name: event.target.value })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Angenommen am" htmlFor={FIELD.date} required error={errors[FIELD.date]}>
          <DatePicker
            id={FIELD.date}
            ariaLabel="Angenommen am"
            value={form.acceptedOn ? new Date(`${form.acceptedOn}T00:00:00`) : undefined}
            disabled={disabled}
            onChange={(date) => update({ acceptedOn: date ? toLocalDateString(date) : '' })}
          />
        </Field>
        <Field label="Angenommen per" htmlFor={FIELD.channel} required error={errors[FIELD.channel]}>
          <Select
            value={form.channel ?? ''}
            disabled={disabled}
            onValueChange={(value) =>
              update({ channel: ACCEPTANCE_CHANNELS.find((option) => option === value) ?? null })
            }
          >
            <SelectTrigger id={FIELD.channel} className="w-full">
              <SelectValue placeholder="Auswählen" />
            </SelectTrigger>
            <SelectContent>
              {ACCEPTANCE_CHANNELS.map((option) => (
                <SelectItem key={option} value={option}>
                  {ACCEPTANCE_CHANNEL_LABELS[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
    </>
  );
}

/** The revision's Bedarfs- and Alternativpositionen to tick; one Alternativposition per replaced Position. */
function AcceptanceOptions({
  options,
  chosen,
  disabled,
  onChange,
}: {
  options: readonly OfferOption[];
  chosen: readonly string[];
  disabled: boolean;
  onChange: (chosen: string[]) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Gewählte Optionen</legend>
      {options.map((option) => (
        <div key={option.number} className="flex items-start gap-2">
          <Checkbox
            id={`offer-accept-option-${option.number}`}
            checked={chosen.includes(option.number)}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(toggled(options, chosen, option, checked === true))}
          />
          <Label
            htmlFor={`offer-accept-option-${option.number}`}
            className="text-sm font-normal wrap-anywhere"
          >
            {optionLabel(option)}
          </Label>
        </div>
      ))}
    </fieldset>
  );
}

/** The Auftragsumfang's net and gross for the chosen options, as the server will compute them. */
function ScopeTotalsLine({ totals }: { totals: ScopeTotals }) {
  return (
    <p className="text-sm">
      Auftragsumfang: <span className="tabular-nums">{formatEuroCents(totals.netCents)}</span> netto,{' '}
      <span className="font-medium tabular-nums">{formatEuroCents(totals.grossCents)}</span> brutto
    </p>
  );
}

function AcceptanceEvidence({
  form,
  update,
  disabled,
}: {
  form: Pick<AcceptanceForm, 'file' | 'note'>;
  update: (patch: Partial<AcceptanceForm>) => void;
  disabled: boolean;
}) {
  const { file } = form;
  return (
    <>
      <Field
        label="Unterschriebenes Angebot oder E-Mail"
        htmlFor={FIELD.document}
        description="Optional. Die Datei liegt danach bei den Dokumenten, nur mit dem Angebot und dem Kunden verknüpft."
      >
        <div className="flex flex-wrap items-center gap-2">
          <FileInput
            buttonLabel="Datei auswählen"
            fileName={file?.name ?? null}
            disabled={disabled}
            onSelect={(file) => update({ file })}
          />
          {file && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => update({ file: null })}
            >
              Entfernen
            </Button>
          )}
        </div>
      </Field>
      <Field label="Notiz" htmlFor={FIELD.note}>
        <Textarea
          id={FIELD.note}
          value={form.note}
          maxLength={2000}
          disabled={disabled}
          onChange={(event) => update({ note: event.target.value })}
        />
      </Field>
    </>
  );
}
