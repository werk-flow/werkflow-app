'use client';

import { useState, type FormEvent } from 'react';

import { RegionContent, Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import type { EmptyStateProps } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import {
  festpreisAmountCents,
  festpreisKey,
  festpreisOpenCents,
  initialRowForm,
  openOf,
  parseStepForm,
  rowAmountCents,
  rowFieldId,
  sourceKey,
  stepForms,
  type RowForm,
} from '@/lib/orders/billing-form';
import {
  reviewSources,
  type BillingReview,
  type BillingSource,
  type FestpreisSource,
  type SaveBillingStepInput,
} from '@/lib/orders/billing-types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { BillingStepFrame, OmittedTimeNotice } from './billing-row';
import { SourceRow } from './billing-source-row';
import { FestpreisRow } from './festpreis-row';

/** What a press saves; `expectedSteps` only when `repeat` sends it again. */
export type StepValues = Pick<SaveBillingStepInput, 'positions' | 'correction' | 'expectedBasisVersion'> &
  Partial<Pick<SaveBillingStepInput, 'expectedSteps'>>;

/** The save of a step or a correction (`useStepSave` in billing-review-content.tsx), with its last answer. */
export type StepSave = {
  /** `input` is what the office typed, which tells a repeated press from a changed one. */
  save: (input: unknown, step: StepValues) => Promise<void>;
  /** Sends the last press again when its answer was lost and `input` has not changed since; false for none. */
  repeat: (input: unknown) => boolean;
  isPending: boolean;
  error: string | null;
  setError: (error: string | null) => void;
};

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

type SourceSectionProps = {
  title: string;
  sources: readonly BillingSource[];
  row: (source: BillingSource) => React.ReactNode;
  empty: EmptyStateProps;
  notice?: React.ReactNode;
};

function SourceSection({ title, sources, row, empty, notice }: SourceSectionProps) {
  const rows = sources.length ? (
    <div className="divide-y">{sources.map(row)}</div>
  ) : (
    <RegionContent state={{ kind: 'empty', empty: { ...empty, size: 'compact' } }} />
  );
  return (
    <Section
      title={title}
      count={sources.length}
      state={{
        kind: 'ready',
        content: (
          <>
            {notice}
            {rows}
          </>
        ),
      }}
    />
  );
}

/** The order lines per order, the used material, and the approved time and travel. */
function SourceSections({ review, row }: { review: BillingReview } & Pick<SourceSectionProps, 'row'>) {
  return (
    <>
      {review.orders.map((order) => (
        <SourceSection
          key={order.id}
          title={`Auftragsumfang aus ${order.offerNumber}`}
          sources={order.sources}
          row={row}
          empty={{
            title: 'Keine Position mit Menge im Angebot.',
            reason: 'Das Angebot enthält hier nur Titel und Texte.',
            nextStep: 'Aus diesem Abschnitt rechnest du nichts ab.',
          }}
        />
      ))}
      {review.changes.map((change) => (
        <SourceSection
          key={change.id}
          title={`Nachtrag aus ${change.offerNumber}: ${change.title}`}
          sources={change.sources}
          row={row}
          empty={{
            title: 'Keine Position mit Menge im Nachtrag.',
            reason: 'Der Nachtrag enthält nur Titel und Texte.',
            nextStep: 'Aus diesem Abschnitt rechnest du nichts ab.',
          }}
        />
      ))}
      <SourceSection
        title="Verbrauchtes Material"
        sources={review.material}
        row={row}
        empty={{
          title: 'Noch kein Material verbraucht.',
          reason: 'Für diese Arbeit ist keine Entnahme gebucht.',
          nextStep: 'Gebuchtes Material erscheint hier.',
        }}
      />
      <SourceSection
        title="Arbeitszeit und Fahrtzeit"
        sources={review.time}
        notice={
          review.omittedTime && <OmittedTimeNotice time={review.omittedTime} empty={!review.time.length} />
        }
        row={row}
        empty={{
          title: 'Noch keine freigegebene Zeit.',
          reason: 'Für diese Arbeit ist keine Arbeits- oder Fahrtzeit freigegeben.',
          nextStep: 'Freigegebene Zeiten erscheinen hier.',
        }}
      />
    </>
  );
}

/** What the office typed, and the Abrechnungsgrundlage version it reviewed at the first edit. */
type Draft = { rows: Record<string, RowForm>; basisVersion: number | null };

/** A new step: what each source hands on, the net sum of it, and „Schritt speichern“. */
export function StepForm({ review, stepSave }: { review: BillingReview; stepSave: StepSave }) {
  const sources = reviewSources(review);
  const { festpreis } = review;
  const [draft, setDraft] = useState<Draft | null>(null);
  // Capture the version with the first edit. Until then, defaults follow the latest review.
  const basisVersion = draft ? draft.basisVersion : (review.chargingBasis?.version ?? null);
  const edit = (key: string, form: RowForm) =>
    setDraft((current) => ({
      rows: { ...current?.rows, [key]: form },
      basisVersion: current ? current.basisVersion : (review.chargingBasis?.version ?? null),
    }));
  const forms = stepForms(sources, festpreis, draft?.rows ?? {});
  const festpreisForm = festpreis && forms[festpreisKey(festpreis)];
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { save, repeat, isPending, error, setError } = stepSave;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseStepForm(sources, forms, festpreis);
    // The step of a lost answer may have used up what the rows check against: the press asks for it again.
    if (!(parsed.ok && parsed.value.length > 0) && repeat(draft)) return;
    const nothing = parsed.ok && parsed.value.length === 0 ? nothingChosen(sources, festpreis) : {};
    const fieldErrors = parsed.ok ? nothing : parsed.errors;
    setErrors(fieldErrors);
    if (focusFirstInvalidField(fieldErrors) || !parsed.ok) return;
    if (parsed.value.length === 0) {
      setError('Es ist nichts mehr offen.');
      return;
    }
    void save(draft, { positions: parsed.value, correction: null, expectedBasisVersion: basisVersion });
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
    <form data-pattern="form" onSubmit={submit} noValidate>
      <BillingStepFrame
        feedback={error && <ErrorText>{error}</ErrorText>}
        sum={
          <>
            Netto abrechenbar in diesem Schritt:{' '}
            <span className="font-medium tabular-nums">
              {formatScreenEuroCents(stepNetCents(review, sources, forms))}
            </span>
          </>
        }
        submit={
          <Button type="submit" size="form-submit" pending={isPending} disabled={isPending}>
            Schritt speichern
          </Button>
        }
      >
        {festpreis && festpreisForm && (
          <Section
            title="Festpreis"
            state={{
              kind: 'ready',
              content: (
                <FestpreisRow
                  festpreis={festpreis}
                  form={festpreisForm}
                  errors={errors}
                  disabled={isPending}
                  onChange={(form) => edit(festpreisKey(festpreis), form)}
                />
              ),
            }}
          />
        )}
        <SourceSections review={review} row={row} />
      </BillingStepFrame>
    </form>
  );
}
