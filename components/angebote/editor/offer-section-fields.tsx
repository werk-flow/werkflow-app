'use client';

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';

import { move } from '@/components/arbeitsvorlagen/work-template-editor-shared';
import { InvoiceLineSourceNote } from '@/components/rechnungen/invoice-catalog-line';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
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
import { OfferCatalogPicker } from './offer-article-picker';
import { OfferPackagePicker } from './offer-package-picker';
import { PositionCostFields } from './offer-position-cost-fields';
import { PositionPackageNote, PositionPriceSourceNote } from './offer-price-source-note';
import { PositionTypeFields } from './offer-position-type-fields';
import { TextBlockPicker } from '../textbausteine/text-block-picker';

type Errors = Record<string, string | undefined>;

/** Up, down and remove for a Titel or a position; the labels name which one. */
export function OrderButtons({
  label,
  index,
  count,
  onMove,
  onRemove,
  disabled,
}: {
  label: string;
  index: number;
  count: number;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button
        type="button"
        size="icon"
        variant="ghost"
        disabled={disabled || index === 0}
        onClick={() => onMove(-1)}
        aria-label={`${label} nach oben`}
      >
        <ArrowUp className="size-4" />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        disabled={disabled || index === count - 1}
        onClick={() => onMove(1)}
        aria-label={`${label} nach unten`}
      >
        <ArrowDown className="size-4" />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        disabled={disabled}
        onClick={onRemove}
        aria-label={`${label} entfernen`}
      >
        <Trash2 className="size-4" />
      </Button>
    </div>
  );
}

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
  onPickCatalog: () => () => void;
  /** Appends Positionen to this Titel as it is when the article's, Leistung's or Paket's prices arrive. */
  onAddCatalog: (positions: PositionForm[]) => void;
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
    <li className="space-y-3 rounded-lg border p-3 sm:p-4">
      <div className="flex items-end gap-2">
        <Field
          label={`Titel ${number}`}
          htmlFor={titleId}
          required
          error={errors[titleId]}
          className="min-w-0 flex-1"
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
  if (positions.length === 0) return null;
  const numbers = positionNumbers(number, positions);
  return (
    <ol className="divide-y rounded-lg border">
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
  onPickCatalog: () => () => void;
  onAddCatalog: (positions: PositionForm[]) => void;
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
      onAdd={(line) => onAddCatalog([catalogPositionForm(`${kind}-${crypto.randomUUID()}`, line)])}
      disabled={disabled}
    />
  );
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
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
        {picker('leistung', 'Leistung')}
        {picker('article', 'Artikel')}
        <OfferPackagePicker
          offerId={offerId}
          id={`offer-section-${sectionIndex}-package`}
          label={`Leistungspaket in Titel ${number} einfügen`}
          onPick={onPickCatalog}
          onAdd={onAddCatalog}
          disabled={disabled}
        />
      </div>
      <p className="text-sm font-medium tabular-nums">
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
    <>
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
    </>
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
    <li aria-label={label} className="space-y-3 p-3 sm:p-4">
      <PositionHead label={label} number={number} position={position} order={order} disabled={disabled} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Bezeichnung" htmlFor={fieldId('name')} required error={errors[fieldId('name')]}>
          <Input
            value={position.name}
            onChange={(event) => onChange({ ...position, name: event.target.value })}
            maxLength={200}
            autoComplete="off"
            disabled={disabled}
          />
        </Field>
        <div className="space-y-2">
          <Field label="Beschreibung" htmlFor={`${fieldId('name')}-description`}>
            <Textarea
              value={position.description}
              onChange={(event) => onChange({ ...position, description: event.target.value })}
              maxLength={4000}
              rows={2}
              disabled={disabled}
            />
          </Field>
          {position.kind !== 'adjustment' && (
            <TextBlockPicker
              kind="position"
              id={`${fieldId('name')}-text-block`}
              label={`Textbaustein in die Beschreibung von ${label} einfügen`}
              current={position.description}
              onInsert={(description) => onChange({ ...position, description })}
              disabled={disabled}
            />
          )}
        </div>
      </div>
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
          <PositionCostFields
            costId={fieldId('cost')}
            markupId={fieldId('markup')}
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

/** Menge, Einheit, Netto-Preis, MwSt. and the position's amount. */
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
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(4,minmax(0,1fr))_auto] sm:items-end">
      <Field label="Menge" htmlFor={fieldId('quantity')} required error={errors[fieldId('quantity')]}>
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
        label={position.priceQuantity === 1 ? 'Einzelpreis netto' : `Netto je ${position.priceQuantity}`}
        htmlFor={fieldId('price')}
        required
        error={errors[fieldId('price')]}
      >
        <Input
          inputMode="decimal"
          autoComplete="off"
          value={position.price}
          onChange={(event) => onChange(withTypedPrice(position, event.target.value))}
          placeholder="0,00"
          disabled={disabled}
        />
      </Field>
      <PositionTaxField id={taxId} position={position} onChange={onChange} disabled={disabled} />
      <p className="col-span-2 text-right text-sm font-medium tabular-nums sm:col-span-1 sm:min-w-28 sm:pb-2">
        <span className="sr-only">
          {position.positionType === 'normal' ? 'Betrag netto: ' : 'Betrag netto, nicht in der Summe: '}
        </span>
        {figures === null
          ? '–'
          : position.positionType === 'normal'
            ? formatEuroCents(figures.saleCents)
            : `(${formatEuroCents(figures.saleCents)})`}
      </p>
    </div>
  );
}
