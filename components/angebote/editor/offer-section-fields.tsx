'use client';

import { Plus } from 'lucide-react';

import { move } from '@/components/arbeitsvorlagen/work-template-editor-shared';
import { InvoiceLineSourceNote } from '@/components/rechnungen/invoice-line-source-note';
import { OrderButtons } from '@/components/angebote/order-buttons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AREA_COLUMN } from '@/components/shared/page-shell';
import { FormPair } from '@/components/shared/form-pair';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { formatEuroCents } from '@/lib/document-rendering/format';
import type { InvoiceLineSourceKind } from '@/lib/invoices/line-sources';
import type { OfferCalculation, PositionFigures } from '@/lib/offers/calculation';
import {
  catalogPositionForm,
  contentFieldId,
  emptyPosition,
  withTypedPrice,
  type PositionField,
  type PositionForm,
  type SectionForm,
} from '@/lib/offers/content-form';
import { positionNumbers } from '@/lib/offers/numbering';
import type { OfferPosition } from '@/lib/offers/types';
import { AdjustmentFields, PositionTaxField, PositionUnitField } from './offer-position-fields';
import type { OfferPickHandler, OfferPickKind } from './offer-content-editor';
import { OfferCatalogPicker } from './offer-article-picker';
import { OfferPackagePicker } from './offer-package-picker';
import { PositionCostFields } from './offer-position-cost-fields';
import { PositionPackageNote, PositionPriceSourceNote } from './offer-price-source-note';
import { PositionTypeFields } from './offer-position-type-fields';
import { PositionDescriptionField } from './offer-position-description';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';

type Errors = Record<string, string | undefined>;

type OfferSectionFieldsProps = {
  /** The offer whose customer's conditions price a Position from an article or a Leistung. */
  offerId: string;
  index: number;
  count: number;
  section: SectionForm;
  /** The Titel's amounts and calculation, or null while a position cannot be read. */
  figures: OfferCalculation['sections'][number] | null;
  onChange: (section: SectionForm) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
  /** Holds the editor's text while a picked article's or Leistung's price is read; answers its release. */
  onPickCatalog: OfferPickHandler;
  /** Appends Positionen to this Titel as it is when the article's, Leistung's or Paket's prices arrive. */
  onAddCatalog: (kind: OfferPickKind, positions: PositionForm[]) => void;
  newKey: () => string;
  errors: Errors;
  disabled: boolean;
};

/** One Titel: its name, its positions in order, its subtotal, and adding a position, an article or a text line. */
export function OfferSectionFields({
  offerId,
  index,
  count,
  section,
  figures,
  onChange,
  onMove,
  onRemove,
  onPickCatalog,
  onAddCatalog,
  newKey,
  errors,
  disabled,
}: OfferSectionFieldsProps) {
  const number = String(index + 1);
  const titleId = contentFieldId(index, 'title');
  const setPositions = (positions: PositionForm[]) => onChange({ ...section, positions });
  return (
    <li style={AREA_COLUMN} className="grid min-w-0 grid-cols-1 gap-4 not-first:mt-7.5 md:gap-4.5">
      <div className="flex items-end gap-2">
        <Field
          density="form"
          label={`Titel ${number}`}
          htmlFor={titleId}
          required
          error={errors[titleId]}
          className="flex-1"
        >
          <Input
            value={section.title}
            onChange={(event) => onChange({ ...section, title: event.target.value })}
            maxLength={200}
            autoComplete="off"
            placeholder="zum Beispiel Heizung"
            disabled={disabled}
          />
        </Field>
        <OrderButtons
          label={`Titel ${number}`}
          index={index}
          count={count}
          onMove={onMove}
          onRemove={onRemove}
          disabled={disabled}
        />
      </div>
      <PositionList
        sectionIndex={index}
        number={number}
        positions={section.positions}
        figures={figures?.positions ?? null}
        onChange={setPositions}
        errors={errors}
        disabled={disabled}
      />
      <SectionFooter
        offerId={offerId}
        sectionIndex={index}
        number={number}
        netCents={figures?.saleCents ?? null}
        onAdd={(kind) => setPositions([...section.positions, emptyPosition(newKey(), kind)])}
        onPickCatalog={onPickCatalog}
        onAddCatalog={onAddCatalog}
        disabled={disabled}
      />
    </li>
  );
}

/** The positions of one Titel in order, each with its fields and its order buttons. */
function PositionList({
  sectionIndex,
  number,
  positions,
  figures,
  onChange,
  errors,
  disabled,
}: {
  sectionIndex: number;
  number: string;
  positions: PositionForm[];
  figures: Array<PositionFigures | null> | null;
  onChange: (positions: PositionForm[]) => void;
  errors: Errors;
  disabled: boolean;
}) {
  // Hidden while empty: the buttons that add a position follow right below.
  if (positions.length === 0) return null;
  const numbers = positionNumbers(number, positions);
  return (
    <ol className="divide-y">
      {positions.map((position, index) => (
        <PositionFields
          key={position.key}
          fieldId={(field) => contentFieldId(sectionIndex, { position: index, field })}
          number={numbers[index] ?? null}
          position={position}
          figures={figures?.[index] ?? null}
          titel={{ index, positions, numbers, figures }}
          onChange={(next) => onChange(positions.map((current, at) => (at === index ? next : current)))}
          order={{
            index,
            count: positions.length,
            onMove: (direction) => onChange(move(positions, index, direction)),
            onRemove: () => onChange(positions.filter((_position, at) => at !== index)),
          }}
          errors={errors}
          disabled={disabled}
        />
      ))}
    </ol>
  );
}

/** Adding a position, an article or a text line, and the Titel's subtotal. */
function SectionFooter({
  offerId,
  sectionIndex,
  number,
  netCents,
  onAdd,
  onPickCatalog,
  onAddCatalog,
  disabled,
}: {
  offerId: string;
  sectionIndex: number;
  number: string;
  netCents: number | null;
  onAdd: (kind: OfferPosition['kind']) => void;
  onPickCatalog: OfferPickHandler;
  onAddCatalog: (kind: OfferPickKind, positions: PositionForm[]) => void;
  disabled: boolean;
}) {
  const picker = (kind: InvoiceLineSourceKind, label: string) => (
    <OfferCatalogPicker
      offerId={offerId}
      kind={kind}
      id={`offer-section-${sectionIndex}-${kind}`}
      label={`${label} zu Titel ${number} hinzufügen`}
      onPick={onPickCatalog}
      // The answer arrives after other edits may have changed the Titel: the editor appends it to the current one.
      onAdd={(line) => onAddCatalog(kind, [catalogPositionForm(`${kind}-${crypto.randomUUID()}`, line)])}
      disabled={disabled}
    />
  );
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => onAdd('free')} disabled={disabled}>
          <Plus className="size-4" />
          Position
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => onAdd('text')} disabled={disabled}>
          <Plus className="size-4" />
          Text
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onAdd('adjustment')}
          disabled={disabled}
        >
          <Plus className="size-4" />
          Nachlass oder Zuschlag
        </Button>
      </div>
      <FormPair>
        {picker('leistung', 'Leistung')}
        {picker('article', 'Artikel')}
      </FormPair>
      <OfferPackagePicker
        offerId={offerId}
        id={`offer-section-${sectionIndex}-package`}
        label={`Leistungspaket in Titel ${number} einfügen`}
        onPick={onPickCatalog}
        onAdd={(positions) => onAddCatalog('package', positions)}
        disabled={disabled}
      />
      <p className="text-right text-sm font-medium tabular-nums">
        {`Summe Titel ${number}: `}
        {netCents === null ? '–' : formatEuroCents(netCents)}
      </p>
    </div>
  );
}

type PositionProps = {
  fieldId: (field: PositionField) => string;
  /** As printed, for example `1.2`; null for a text line. */
  number: string | null;
  position: PositionForm;
  /** The position's amount, cost and margin, or null while it cannot be read or for a text line. */
  figures: PositionFigures | null;
  /** The position's place among its Titel's positions, their numbers and figures, which an Alternativposition names. */
  titel: {
    index: number;
    positions: readonly PositionForm[];
    numbers: ReadonlyArray<string | null>;
    figures: ReadonlyArray<PositionFigures | null> | null;
  };
  onChange: (position: PositionForm) => void;
  order: { index: number; count: number; onMove: (direction: -1 | 1) => void; onRemove: () => void };
  errors: Errors;
  disabled: boolean;
};

/** The number, the kind's badge and the order buttons on one line at every width, then where the Position came from. */
function PositionHead({
  label,
  number,
  position,
  order,
  disabled,
}: Pick<PositionProps, 'number' | 'position' | 'order' | 'disabled'> & { label: string }) {
  const typeBadge =
    position.kind === 'adjustment'
      ? { rabatt: 'Nachlass', zuschlag: 'Zuschlag' }[position.adjustment]
      : position.kind === 'free' &&
        { normal: null, bedarf: 'Bedarf', alternative: 'Alternative' }[position.positionType];
  return (
    <div className="min-w-0 space-y-1 wrap-anywhere">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
          {number ?? <Badge variant="secondary">Text</Badge>}
          {typeBadge && <Badge variant="outline">{typeBadge}</Badge>}
        </span>
        <OrderButtons label={label} {...order} disabled={disabled} />
      </div>
      {position.kind === 'free' && position.source && <InvoiceLineSourceNote source={position.source} />}
      {position.kind === 'free' && <PositionPriceSourceNote priceSource={position.priceSource} />}
      {position.kind === 'free' && position.packageSource && (
        <PositionPackageNote packageSource={position.packageSource} />
      )}
    </div>
  );
}

function PositionFields({
  fieldId,
  number,
  position,
  figures,
  titel,
  onChange,
  order,
  errors,
  disabled,
}: PositionProps) {
  const label = number ? `Position ${number}` : 'Text';
  return (
    <li aria-label={label} className="grid min-w-0 grid-cols-1 gap-4 py-4 first:pt-0 last:pb-0 md:gap-4.5">
      <PositionHead label={label} number={number} position={position} order={order} disabled={disabled} />
      <FormPair>
        <Field
          density="form"
          label="Bezeichnung"
          htmlFor={fieldId('name')}
          required
          error={errors[fieldId('name')]}
        >
          <Input
            value={position.name}
            onChange={(event) => onChange({ ...position, name: event.target.value })}
            maxLength={200}
            autoComplete="off"
            disabled={disabled}
          />
        </Field>
        <PositionDescriptionField
          id={`${fieldId('name')}-description`}
          label={label}
          position={position}
          onChange={onChange}
          disabled={disabled}
        />
      </FormPair>
      {position.kind === 'adjustment' && (
        <AdjustmentFields
          fieldId={fieldId}
          position={position}
          figures={figures}
          onChange={onChange}
          errors={errors}
          disabled={disabled}
        />
      )}
      {position.kind === 'free' && (
        <>
          <PositionTypeFields
            alternativeId={fieldId('alternative')}
            {...titel}
            onChange={onChange}
            error={errors[fieldId('alternative')]}
            disabled={disabled}
          />
          <PositionAmountFields
            fieldId={fieldId}
            position={position}
            figures={figures}
            onChange={onChange}
            errors={errors}
            disabled={disabled}
          />
        </>
      )}
    </li>
  );
}

/** One grid keeps cost and markup under quantity and unit, even when a field shows an error. */
function PositionAmountFields({
  fieldId,
  position,
  figures,
  onChange,
  errors,
  disabled,
}: Omit<PositionProps, 'number' | 'order' | 'titel'>) {
  const unitId = fieldId('unit');
  const taxId = `${fieldId('price')}-tax`;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 wrap-anywhere hyphens-auto sm:gap-x-6 lg:grid-cols-5 lg:gap-y-4.5">
      <Field
        density="form"
        className="grid-cols-1"
        label="Menge"
        htmlFor={fieldId('quantity')}
        required
        error={errors[fieldId('quantity')]}
      >
        <Input
          inputMode="decimal"
          autoComplete="off"
          value={position.quantity}
          onChange={(event) => onChange({ ...position, quantity: event.target.value })}
          disabled={disabled}
        />
      </Field>
      <PositionUnitField
        id={unitId}
        position={position}
        onChange={onChange}
        error={errors[unitId]}
        disabled={disabled}
      />
      <Field
        density="form"
        className="grid-cols-1"
        label={position.priceQuantity === 1 ? 'Einzelpreis netto' : `Netto je ${position.priceQuantity}`}
        htmlFor={fieldId('price')}
        required
        error={errors[fieldId('price')]}
      >
        <Input
          kind={AMOUNT_KIND}
          value={position.price}
          onChange={(event) => onChange(withTypedPrice(position, event.target.value))}
          placeholder="0,00"
          disabled={disabled}
        />
      </Field>
      <PositionTaxField id={taxId} position={position} onChange={onChange} disabled={disabled} />
      <p className="min-w-0 text-right text-sm font-medium tabular-nums self-start lg:mt-8">
        <span className="sr-only">
          {position.positionType === 'normal' ? 'Betrag netto: ' : 'Betrag netto, nicht in der Summe: '}
        </span>
        {figures === null
          ? '–'
          : position.positionType === 'normal'
            ? formatEuroCents(figures.saleCents)
            : `(${formatEuroCents(figures.saleCents)})`}
      </p>
      <PositionCostFields
        costId={fieldId('cost')}
        markupId={fieldId('markup')}
        position={position}
        figures={figures}
        onChange={onChange}
        errors={errors}
        disabled={disabled}
      />
    </div>
  );
}
