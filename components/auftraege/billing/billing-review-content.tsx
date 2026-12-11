'use client';

import { useState } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { Badge } from '@/components/ui/badge';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { saveBillingStep } from '@/lib/orders/billing-actions';
import { ownWrites } from '@/lib/realtime/own-writes';
import {
  festpreisAmountCents,
  festpreisKey,
  festpreisOpenCents,
  heldBalance,
  initialRowForm,
  openOf,
  overReviewed,
  parseCorrectionForm,
  parseStepForm,
  quantityLabel,
  rowAmountCents,
  rowFieldId,
  sourceKey,
  stepForms,
  type RowForm,
} from '@/lib/orders/billing-form';
import {
  hasFixedPrice,
  isTimeKind,
  reviewSources,
  type BillingPrice,
  type BillingReview,
  type BillingSource,
  type BillingStep,
  type FestpreisSource,
  type SaveBillingStepInput,
} from '@/lib/orders/billing-types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { ChoiceField, ReasonField, type RowFieldProps } from './billing-row-fields';
import { StepHistory } from './billing-step-history';
import { ChargingBasisNote, FestpreisRow } from './festpreis-row';

const SAVE_FAILED = 'Der Schritt konnte nicht gespeichert werden. Versuche es erneut.';
const SAVE_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  save_failed: SAVE_FAILED,
  billing_changed: 'Inzwischen wurde ein anderer Abrechnungsschritt gespeichert. Lade die Seite neu.',
  time_changed: 'Gerade wurde Zeit erfasst oder korrigiert. Speichere den Schritt noch einmal.',
  quantity_exceeds_remaining: 'Eine Menge ist größer als das, was noch offen ist. Lade die Seite neu.',
  source_not_found: 'Eine Position gibt es so nicht mehr. Lade die Seite neu.',
  step_not_found: 'Den Schritt, den du korrigierst, gibt es nicht. Lade die Seite neu.',
  step_is_correction: 'Eine Korrektur lässt sich nicht korrigieren. Korrigiere den ursprünglichen Schritt.',
  work_without_order: 'Diese Arbeit hat weder einen Auftragsumfang noch eine Abrechnungsgrundlage.',
  basis_changed: 'Inzwischen wurde die Abrechnungsgrundlage geändert. Lade die Seite neu.',
  work_not_found: 'Diese Arbeit gibt es nicht mehr.',
};

function priceLabel(price: Pick<BillingPrice, 'priceQuantity'> & { amountCents: number }, unitLabel: string) {
  return `${formatEuroCents(price.amountCents)} je ${price.priceQuantity === 1 ? '' : `${price.priceQuantity} `}${unitLabel}`;
}

type StepSave = ReturnType<typeof useStepSave>;

/**
 * Saves one step: a retried unchanged press replays it; the form stays
 * pending until the page shows it. It lives above the forms, which remount
 * with the new step, so its banner outlives them.
 */
function useStepSave(review: BillingReview, onSaved: () => void) {
  const { showBanner } = useBanner();
  const attempt = usePayloadAttemptKey();
  const { run, isPending } = usePendingTask();
  const settle = useSettleOnChange(review.steps.length);
  const [error, setError] = useState<string | null>(null);
  const save = (step: Pick<SaveBillingStepInput, 'positions' | 'correction' | 'expectedBasisVersion'>) =>
    run(async () => {
      setError(null);
      const since = settle.markChange();
      const values = {
        work: { targetType: review.work.targetType, targetId: review.work.targetId },
        expectedSteps: review.steps.length,
        ...step,
      };
      // The save's stamp marks the Realtime echo of its billing review signal as this tab's own write.
      const result = await ownWrites
        .track(saveBillingStep({ ...values, attemptKey: attempt.keyFor(JSON.stringify(values)) }))
        .catch(() => null);
      if (!result?.success) {
        setError(result ? describeFailure(result.error, SAVE_FAILURE_MESSAGES, SAVE_FAILED) : SAVE_FAILED);
        return;
      }
      if (await settle.confirmChange(since))
        showBanner({ variant: 'success', message: `Abrechnungsschritt ${result.number} ist gespeichert.` });
      onSaved();
    });
  return { save, isPending, error, setError };
}

type RowProps = RowFieldProps & { source: BillingSource };

/** A source's decision, quantity, price (but an order line's, which is fixed) and exclusion reason. */
function SourceControls({ source, form, errors, disabled, onChange }: RowProps) {
  const key = sourceKey(source);
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <ChoiceField
        id={rowFieldId(key, 'choice')}
        form={form}
        errors={errors}
        disabled={disabled}
        onChange={onChange}
      />
      {form.choice !== 'skip' && (
        <Field
          label={`Menge (${source.unitLabel})`}
          htmlFor={rowFieldId(key, 'quantity')}
          required
          error={errors[rowFieldId(key, 'quantity')]}
        >
          <Input
            id={rowFieldId(key, 'quantity')}
            inputMode="decimal"
            value={form.quantity}
            disabled={disabled}
            onChange={(event) => onChange({ ...form, quantity: event.target.value })}
          />
        </Field>
      )}
      {form.choice !== 'skip' && !hasFixedPrice(source.kind) && (
        <Field
          label={`Preis netto je ${source.price && source.price.priceQuantity !== 1 ? `${source.price.priceQuantity} ` : ''}${source.unitLabel}`}
          htmlFor={rowFieldId(key, 'price')}
          required
          error={errors[rowFieldId(key, 'price')]}
        >
          <Input
            id={rowFieldId(key, 'price')}
            inputMode="decimal"
            value={form.price}
            disabled={disabled}
            onChange={(event) => onChange({ ...form, price: event.target.value })}
          />
        </Field>
      )}
      <ReasonField
        id={rowFieldId(key, 'reason')}
        form={form}
        errors={errors}
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
}

/**
 * The row's state: what is open, all reviewed, more reviewed than its lowered
 * use left, or time a Zeitkorrektur lowered to credit.
 */
function SourceBadge({ source }: { source: BillingSource }) {
  if (overReviewed(source)) return <Badge variant="warning">Mehr geprüft als verbraucht</Badge>;
  const open = openOf(source);
  if (open < 0)
    return <Badge variant="warning">{`Gutschrift ${quantityLabel(-open, source.unitLabel)}`}</Badge>;
  return (
    <Badge variant={open === 0 ? 'success' : 'secondary'}>
      {open === 0 ? 'Vollständig geprüft' : `Offen ${quantityLabel(open, source.unitLabel)}`}
    </Badge>
  );
}

const AVAILABLE_LABELS: Record<BillingSource['kind'], string> = {
  auftragsumfang: 'Bestellt',
  nachtrag: 'Bestellt',
  material: 'Verbraucht',
  time: 'Freigegeben',
  travel: 'Freigegeben',
};

function SourceRow({ source, form, errors, disabled, onChange }: RowProps) {
  const title = [[source.number, source.name].filter(Boolean).join(' '), source.detail]
    .filter(Boolean)
    .join(' · ');
  const facts = [
    `${AVAILABLE_LABELS[source.kind]} ${quantityLabel(source.available, source.unitLabel)}`,
    `davon abrechenbar ${quantityLabel(source.handedOn.billable, source.unitLabel)}`,
    `ausgeschlossen ${quantityLabel(source.handedOn.excluded, source.unitLabel)}`,
    source.price &&
      priceLabel({ ...source.price, amountCents: source.price.unitPriceCents }, source.unitLabel),
    source.cost && `Kosten ${priceLabel(source.cost, source.unitLabel)}`,
  ].filter(Boolean);
  return (
    <div
      role="group"
      aria-label={title}
      className="space-y-3 rounded-lg border bg-card p-4 text-sm shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium wrap-anywhere">{title}</p>
        <SourceBadge source={source} />
      </div>
      <p className="text-muted-foreground">{facts.join(' · ')}</p>
      {openOf(source) < 0 && isTimeKind(source.kind) && (
        <p>
          Eine Zeitkorrektur hat die freigegebene Zeit gesenkt. Die Differenz geht als Gutschrift in diesen
          Schritt.
        </p>
      )}
      {overReviewed(source) && (
        <p>
          Verbraucht ist jetzt weniger, als die Schritte schon geprüft haben. Korrigiere unten den passenden
          Schritt.
        </p>
      )}
      {openOf(source) !== 0 && (
        <SourceControls source={source} form={form} errors={errors} disabled={disabled} onChange={onChange} />
      )}
    </div>
  );
}

/** The net amount the step's billable rows add up to, as the save would value them. */
function stepNetCents(
  review: BillingReview,
  sources: readonly BillingSource[],
  forms: Readonly<Record<string, RowForm>>,
): number {
  const { festpreis } = review;
  const festpreisForm = festpreis && forms[festpreisKey(festpreis)];
  return sources.reduce(
    (sum, source) => {
      const form = forms[sourceKey(source)];
      return sum + ((form && rowAmountCents(source, form, review.steps)) ?? 0);
    },
    (festpreis && festpreisForm && festpreisAmountCents(festpreis, festpreisForm)) ?? 0,
  );
}

/** The first open row's decision, marked when the office chose nothing: the Festpreis's first. */
function nothingChosen(
  sources: readonly BillingSource[],
  festpreis: FestpreisSource | null,
): Record<string, string> {
  const openSource = sources.find((source) => openOf(source) !== 0);
  const openKey =
    festpreis && festpreisOpenCents(festpreis) > 0
      ? festpreisKey(festpreis)
      : openSource && sourceKey(openSource);
  return openKey ? { [rowFieldId(openKey, 'choice')]: 'Wähle mindestens eine Position.' } : {};
}

/** The order lines per order, the used material, and the approved time and travel. */
function SourceSections({
  review,
  row,
}: {
  review: BillingReview;
  row: (source: BillingSource) => React.ReactNode;
}) {
  return (
    <>
      {review.orders.map((order) => (
        <section key={order.id} aria-label={`Auftragsumfang aus ${order.offerNumber}`} className="space-y-3">
          <SectionTitle>{`Auftragsumfang aus ${order.offerNumber}`}</SectionTitle>
          {order.sources.length ? (
            order.sources.map(row)
          ) : (
            <EmptyState size="compact" title="Keine Position mit Menge im Angebot." />
          )}
        </section>
      ))}
      {review.changes.map((change) => (
        <section key={change.id} aria-label={`Nachtrag aus ${change.offerNumber}`} className="space-y-3">
          <SectionTitle>{`Nachtrag aus ${change.offerNumber}: ${change.title}`}</SectionTitle>
          {change.sources.length ? (
            change.sources.map(row)
          ) : (
            <EmptyState size="compact" title="Keine Position mit Menge im Nachtrag." />
          )}
        </section>
      ))}
      <section aria-labelledby="billing-material-title" className="space-y-3">
        <SectionTitle id="billing-material-title">Verbrauchtes Material</SectionTitle>
        {review.material.length ? (
          review.material.map(row)
        ) : (
          <EmptyState size="compact" title="Noch kein Material verbraucht." />
        )}
      </section>
      <section aria-labelledby="billing-time-title" className="space-y-3">
        <SectionTitle id="billing-time-title">Arbeitszeit und Fahrtzeit</SectionTitle>
        {review.time.length ? (
          review.time.map(row)
        ) : (
          <EmptyState size="compact" title="Noch keine freigegebene Zeit." />
        )}
      </section>
    </>
  );
}

function StepForm({ review, stepSave }: { review: BillingReview; stepSave: StepSave }) {
  const sources = reviewSources(review);
  const { festpreis } = review;
  const [draft, setDraft] = useState<{ rows: Record<string, RowForm>; basisVersion: number | null } | null>(
    null,
  );
  // Capture the version with the first edit. Until then, defaults follow the latest review.
  const reviewedBasisVersion = draft ? draft.basisVersion : (review.chargingBasis?.version ?? null);
  const edit = (key: string, form: RowForm) =>
    setDraft((current) => ({
      rows: { ...current?.rows, [key]: form },
      basisVersion: current ? current.basisVersion : (review.chargingBasis?.version ?? null),
    }));
  const forms = stepForms(sources, festpreis, draft?.rows ?? {});
  const festpreisForm = festpreis && forms[festpreisKey(festpreis)];
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { save, isPending, error, setError } = stepSave;
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseStepForm(sources, forms, festpreis);
    const nothing = parsed.ok && parsed.value.length === 0 ? nothingChosen(sources, festpreis) : {};
    const fieldErrors = parsed.ok ? nothing : parsed.errors;
    setErrors(fieldErrors);
    if (focusFirstInvalidField(fieldErrors) || !parsed.ok) return;
    if (parsed.value.length === 0) {
      setError('Es ist nichts mehr offen.');
      return;
    }
    void save({ positions: parsed.value, correction: null, expectedBasisVersion: reviewedBasisVersion });
  };
  const row = (source: BillingSource) => (
    <SourceRow
      key={sourceKey(source)}
      source={source}
      form={forms[sourceKey(source)] ?? initialRowForm(source)}
      errors={errors}
      disabled={isPending}
      onChange={(form) => edit(sourceKey(source), form)}
    />
  );
  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {review.chargingBasis && <ChargingBasisNote basis={review.chargingBasis} />}
      {festpreis && festpreisForm && (
        <section aria-labelledby="billing-festpreis-title" className="space-y-3">
          <SectionTitle id="billing-festpreis-title">Festpreis</SectionTitle>
          <FestpreisRow
            festpreis={festpreis}
            form={festpreisForm}
            errors={errors}
            disabled={isPending}
            onChange={(form) => edit(festpreisKey(festpreis), form)}
          />
        </section>
      )}
      <SourceSections review={review} row={row} />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 shadow-xs">
        <p className="text-sm">
          Netto abrechenbar in diesem Schritt:{' '}
          <span className="font-medium tabular-nums">
            {formatEuroCents(stepNetCents(review, sources, forms))}
          </span>
        </p>
        <Button type="submit" pending={isPending} disabled={isPending}>
          Schritt speichern
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

function CorrectionForm({
  steps,
  step,
  stepSave,
  onClose,
}: {
  steps: readonly BillingStep[];
  step: BillingStep;
  stepSave: StepSave;
  onClose: () => void;
}) {
  // Only what a position still holds after earlier corrections can be handed back.
  const held = step.positions
    .map((position) => ({ position, thousandths: heldBalance(steps, step, position).thousandths }))
    .filter((entry) => entry.thousandths !== 0);
  const [handBack, setHandBack] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { save, isPending, error, setError } = stepSave;
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseCorrectionForm(steps, step, handBack);
    const first = held[0]?.position;
    const fieldErrors: Record<string, string> = parsed.ok
      ? parsed.value.length === 0 && first
        ? { [rowFieldId(first.id, 'quantity')]: 'Gib an, was du zurücknimmst.' }
        : {}
      : parsed.errors;
    setErrors(fieldErrors);
    if (focusFirstInvalidField(fieldErrors) || !parsed.ok) return;
    setError(null);
    void save({ positions: [], correction: { stepId: step.id, handBack: parsed.value } });
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
      <SectionTitle>{`Korrektur zu Schritt ${step.number}`}</SectionTitle>
      <p className="text-sm text-muted-foreground">
        Die Korrektur ist ein neuer Schritt. Was du zurücknimmst, ist danach wieder offen.
      </p>
      {held.length === 0 && <EmptyState size="compact" title="Keine Position mehr zum Zurücknehmen." />}
      {held.map(({ position, thousandths }) => (
        <div key={position.id} className="grid gap-2 border-t pt-3 text-sm sm:grid-cols-2 sm:items-end">
          <p className="wrap-anywhere">
            <span className="font-medium">
              {[position.name, position.detail].filter(Boolean).join(' · ')}
            </span>
            <span className="block text-muted-foreground">
              {`${position.decision === 'billable' ? 'Abrechenbar' : 'Ausgeschlossen'} ${quantityLabel(thousandths, position.unitLabel)}`}
            </span>
          </p>
          <Field
            label={`Zurücknehmen (${position.unitLabel})`}
            htmlFor={rowFieldId(position.id, 'quantity')}
            error={errors[rowFieldId(position.id, 'quantity')]}
          >
            <Input
              id={rowFieldId(position.id, 'quantity')}
              inputMode="decimal"
              value={handBack[position.id] ?? ''}
              disabled={isPending}
              onChange={(event) =>
                setHandBack((current) => ({ ...current, [position.id]: event.target.value }))
              }
            />
          </Field>
        </div>
      ))}
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
          Abbrechen
        </Button>
        <Button type="submit" pending={isPending} disabled={isPending}>
          Korrektur speichern
        </Button>
      </div>
    </form>
  );
}

/** „Abrechnung prüfen“: a new step or correction, and the saved steps with their kept costs. */
export function BillingReviewContent({ review }: { review: BillingReview }) {
  const [correcting, setCorrecting] = useState<BillingStep | null>(null);
  // The step form starts afresh after its own accepted save only: a step another person saved keeps
  // the draft, which the save checks against the refreshed quantities.
  const [savedSteps, setSavedSteps] = useState(0);
  const stepSave = useStepSave(review, () => {
    setCorrecting(null);
    setSavedSteps((count) => count + 1);
  });
  return (
    <div className="space-y-8">
      {correcting ? (
        <CorrectionForm
          steps={review.steps}
          step={correcting}
          stepSave={stepSave}
          onClose={() => setCorrecting(null)}
        />
      ) : review.orders.length || review.chargingBasis ? (
        <StepForm key={savedSteps} review={review} stepSave={stepSave} />
      ) : (
        // Only a job whose project's order superseded its Abrechnungsgrundlage holds steps without either.
        <p className="text-sm text-muted-foreground">
          Der Auftragsumfang des Projekts hat die Abrechnungsgrundlage dieses Auftrags abgelöst. Neue Schritte
          erfasst du im Projekt; die bisherigen Schritte kannst du hier korrigieren.
        </p>
      )}
      <StepHistory
        steps={review.steps}
        disabled={stepSave.isPending}
        onCorrect={(step) => {
          stepSave.setError(null);
          setCorrecting(step);
        }}
      />
    </div>
  );
}
