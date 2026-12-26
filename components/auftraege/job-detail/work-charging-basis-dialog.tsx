'use client';

import { useState } from 'react';

import { OfferSkontoTierFields } from '@/components/angebote/offer-skonto-tier-fields';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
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
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import {
  CHARGING_BASIS_KIND_LABELS,
  CHARGING_BASIS_KINDS,
  MAX_FIXED_PRICE_CENTS,
  ORDER_CHANNEL_LABELS,
  ORDER_CHANNELS,
  type ChargingBasisKind,
  type OrderChannel,
} from '@/lib/orders/charging-basis';
import { parseSkontoTierForms, skontoTierForms, type SkontoTierForm } from '@/lib/offers/skonto-tier-form';
import type { SkontoTier } from '@/lib/offers/skonto-tiers';
import { recordWorkChargingBasis } from '@/lib/orders/charging-basis-actions';
import { parseEuroCents } from '@/lib/price-catalog/money';
import type { WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { ownWrites } from '@/lib/realtime/own-writes';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { toLocalDateString } from '@/lib/utils';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';

const FIELD = {
  kind: 'charging-basis-kind',
  amount: 'charging-basis-amount',
  text: 'charging-basis-text',
  name: 'charging-basis-name',
  date: 'charging-basis-date',
  channel: 'charging-basis-channel',
  note: 'charging-basis-note',
  reason: 'charging-basis-reason',
} as const;

const SAVE_FAILED = 'Die Abrechnungsgrundlage konnte nicht gespeichert werden. Versuche es erneut.';
const FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  save_failed: SAVE_FAILED,
  basis_changed: 'Inzwischen wurde eine neuere Fassung erfasst. Schließe den Dialog und prüfe sie.',
  prices_changed: 'Preise oder Kundenkonditionen haben sich gerade geändert. Speichere noch einmal.',
  work_has_order: 'Dieser Auftrag hat schon einen Auftragsumfang aus einem angenommenen Angebot.',
  work_not_found: 'Der Auftrag wurde nicht gefunden. Lade die Seite neu.',
};

type BasisForm = {
  kind: ChargingBasisKind | null;
  amount: string;
  text: string;
  name: string;
  orderedOn: string;
  channel: OrderChannel | null;
  note: string;
  reason: string;
  /** „Skonto für Anzahlung“ as typed, in the form's order. */
  skontoTiers: SkontoTierForm[];
};
/** By element id, in the form's visual order, so the first is the one to focus. */
type FieldErrors = Record<string, string | undefined>;

function fieldErrors(form: BasisForm, isChange: boolean, today: string): FieldErrors {
  const amount = parseEuroCents(form.amount, MAX_FIXED_PRICE_CENTS);
  const festpreis = form.kind === 'festpreis';
  return {
    [FIELD.kind]: form.kind ? undefined : 'Wähle, wie abgerechnet wird.',
    [FIELD.amount]:
      festpreis && (amount === null || amount === undefined)
        ? 'Gib den Festpreis netto ein, zum Beispiel 480,00.'
        : undefined,
    [FIELD.text]: festpreis && !form.text.trim() ? 'Beschreib, was der Festpreis umfasst.' : undefined,
    ...parseSkontoTierForms(form.skontoTiers).errors,
    [FIELD.name]: form.name.trim() ? undefined : 'Trag ein, wer beauftragt hat.',
    [FIELD.date]: !form.orderedOn
      ? 'Wähle den Tag der Beauftragung.'
      : form.orderedOn > today
        ? 'Die Beauftragung kann nicht in der Zukunft liegen.'
        : undefined,
    [FIELD.channel]: form.channel ? undefined : 'Wähle, wie beauftragt wurde.',
    [FIELD.reason]: isChange && !form.reason.trim() ? 'Gib den Grund der Änderung an.' : undefined,
  };
}

/**
 * The form's values, its field errors once submitted, and the submit that
 * records the version. The tiers start from the newest version's, so a change
 * never drops them unseen.
 */
function useRecordChargingBasis(
  target: WorkLeadTarget,
  newest: { version: number; skontoTiers: readonly SkontoTier[] },
  onClose: () => void,
) {
  const newestVersion = newest.version;
  const { showBanner } = useBanner();
  const today = getBusinessTodayIso();
  // The version the dialog opened on: one recorded meanwhile refuses the save instead of being replaced.
  const [expectedVersion] = useState(newestVersion);
  const attempt = usePayloadAttemptKey();
  const [form, setForm] = useState<BasisForm>({
    kind: null,
    amount: '',
    text: '',
    name: '',
    orderedOn: today,
    channel: null,
    note: '',
    reason: '',
    skontoTiers: skontoTierForms(newest.skontoTiers),
  });
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  // The action's answer carries the page with the new version; the dialog stays pending until it is on screen.
  const settle = useSettleOnChange(newestVersion);
  const errors = fieldErrors(form, expectedVersion > 0, today);
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    const amount = parseEuroCents(form.amount, MAX_FIXED_PRICE_CENTS);
    if (focusFirstInvalidField(errors) || !form.kind || !form.channel) return;
    const basis =
      form.kind === 'festpreis'
        ? { kind: form.kind, fixedPriceCents: amount ?? 0, fixedPriceText: form.text }
        : { kind: form.kind };
    const values = {
      target,
      expectedVersion,
      reason: form.reason,
      orderedByName: form.name,
      orderedOn: form.orderedOn,
      orderChannel: form.channel,
      note: form.note,
      basis,
      skontoTiers: parseSkontoTierForms(form.skontoTiers).tiers,
    };
    void run(async () => {
      setError(null);
      const since = settle.markChange();
      const input = { ...values, attemptKey: attempt.keyFor(JSON.stringify(values)) };
      // Recorded, so this tab skips the Realtime echo of its own write (lib/realtime/own-writes.ts).
      const result = await ownWrites.track(recordWorkChargingBasis(input)).catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED);
        return;
      }
      // A view that did not settle already says so; success shows only for a settled view.
      if (await settle.confirmChange(since))
        showBanner({ variant: 'success', message: 'Die Abrechnungsgrundlage ist erfasst.' });
      onClose();
    });
  };
  const update = (patch: Partial<BasisForm>) => setForm((current) => ({ ...current, ...patch }));
  return {
    form,
    update,
    errors: attempted ? errors : {},
    error,
    isPending,
    submit,
    isChange: expectedVersion > 0,
  };
}

/**
 * „Abrechnungsgrundlage erfassen“ or „ändern“: nach Aufwand or Festpreis,
 * „Skonto für Anzahlung“, who ordered on which day and how. A recorded
 * version stays as it is; a change records the next one with its reason.
 */
export function WorkChargingBasisDialog({
  open,
  onOpenChange,
  target,
  newest,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: WorkLeadTarget;
  /** The newest recorded version, 0 and no tiers for none. */
  newest: { version: number; skontoTiers: readonly SkontoTier[] };
}) {
  const onClose = () => onOpenChange(false);
  const { form, update, errors, error, isPending, submit, isChange } = useRecordChargingBasis(
    target,
    newest,
    onClose,
  );
  const title = isChange ? 'Abrechnungsgrundlage ändern' : 'Abrechnungsgrundlage erfassen';
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={isPending}>
      <DialogContent size="lg">
        <form onSubmit={submit} className="contents" noValidate>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {isChange
                ? 'Die bisherige Fassung bleibt lesbar. Die Änderung wird eine neue Fassung mit Grund.'
                : 'Halte fest, wie der Auftrag ohne Angebot erteilt wurde. Die Fassung wird danach nicht mehr geändert.'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <BasisFields form={form} update={update} errors={errors} disabled={isPending} />
            <OfferSkontoTierFields
              tiers={form.skontoTiers}
              onChange={(skontoTiers) => update({ skontoTiers })}
              errors={errors}
              pending={isPending}
            />
            <OrderFacts form={form} update={update} errors={errors} disabled={isPending} />
            <Field label="Notiz" htmlFor={FIELD.note}>
              <Textarea
                id={FIELD.note}
                value={form.note}
                maxLength={2000}
                disabled={isPending}
                onChange={(event) => update({ note: event.target.value })}
              />
            </Field>
            {isChange && (
              <Field label="Grund der Änderung" htmlFor={FIELD.reason} required error={errors[FIELD.reason]}>
                <Textarea
                  id={FIELD.reason}
                  value={form.reason}
                  maxLength={2000}
                  disabled={isPending}
                  onChange={(event) => update({ reason: event.target.value })}
                />
              </Field>
            )}
            <ErrorText>{error}</ErrorText>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
              Abbrechen
            </Button>
            <Button type="submit" pending={isPending} disabled={isPending}>
              Speichern
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type FieldsProps = {
  form: BasisForm;
  update: (patch: Partial<BasisForm>) => void;
  errors: FieldErrors;
  /** While the version is sent, so what the server records stays what the office sees. */
  disabled: boolean;
};

/** Nach Aufwand or Festpreis with its amount and text. */
function BasisFields({ form, update, errors, disabled }: FieldsProps) {
  return (
    <>
      <Field label="Abrechnung" htmlFor={FIELD.kind} required error={errors[FIELD.kind]}>
        <Select
          value={form.kind ?? ''}
          disabled={disabled}
          onValueChange={(value) =>
            update({ kind: CHARGING_BASIS_KINDS.find((kind) => kind === value) ?? null })
          }
        >
          <SelectTrigger id={FIELD.kind} className="w-full">
            <SelectValue placeholder="Auswählen" />
          </SelectTrigger>
          <SelectContent>
            {CHARGING_BASIS_KINDS.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {CHARGING_BASIS_KIND_LABELS[kind]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {form.kind === 'nach_aufwand' && (
        <p className="text-sm text-muted-foreground">
          Die Stundensätze, Anfahrtspreise und der Materialnachlass dieses Kunden am Tag der Beauftragung
          werden festgehalten. Spätere Preisänderungen ändern sie nicht.
        </p>
      )}
      {form.kind === 'festpreis' && (
        <>
          <Field label="Festpreis netto" htmlFor={FIELD.amount} required error={errors[FIELD.amount]}>
            <Input
              kind={AMOUNT_KIND}
              id={FIELD.amount}
              placeholder="0,00"
              value={form.amount}
              disabled={disabled}
              onChange={(event) => update({ amount: event.target.value })}
            />
          </Field>
          <Field label="Was der Festpreis umfasst" htmlFor={FIELD.text} required error={errors[FIELD.text]}>
            <Textarea
              id={FIELD.text}
              value={form.text}
              maxLength={2000}
              disabled={disabled}
              onChange={(event) => update({ text: event.target.value })}
            />
          </Field>
        </>
      )}
    </>
  );
}

/** Who ordered, on which day and how. */
function OrderFacts({ form, update, errors, disabled }: FieldsProps) {
  return (
    <>
      <Field label="Beauftragt von" htmlFor={FIELD.name} required error={errors[FIELD.name]}>
        <Input
          id={FIELD.name}
          value={form.name}
          maxLength={200}
          autoComplete="off"
          disabled={disabled}
          onChange={(event) => update({ name: event.target.value })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Beauftragt am" htmlFor={FIELD.date} required error={errors[FIELD.date]}>
          <DatePicker
            id={FIELD.date}
            ariaLabel="Beauftragt am"
            value={form.orderedOn ? new Date(`${form.orderedOn}T00:00:00`) : undefined}
            disabled={disabled}
            onChange={(date) => update({ orderedOn: date ? toLocalDateString(date) : '' })}
          />
        </Field>
        <Field label="Beauftragt per" htmlFor={FIELD.channel} required error={errors[FIELD.channel]}>
          <Select
            value={form.channel ?? ''}
            disabled={disabled}
            onValueChange={(value) =>
              update({ channel: ORDER_CHANNELS.find((option) => option === value) ?? null })
            }
          >
            <SelectTrigger id={FIELD.channel} className="w-full">
              <SelectValue placeholder="Auswählen" />
            </SelectTrigger>
            <SelectContent>
              {ORDER_CHANNELS.map((option) => (
                <SelectItem key={option} value={option}>
                  {ORDER_CHANNEL_LABELS[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
    </>
  );
}
