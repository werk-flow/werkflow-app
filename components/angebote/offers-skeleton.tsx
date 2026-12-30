import { formatMarginPercent } from '@/components/angebote/editor/offer-calculation-panel';
import { OfferDetailFrame } from '@/components/angebote/offer-detail-frame';
import { FormPair } from '@/components/shared/form-pair';
import { AREA_COLUMN } from '@/components/shared/page-shell';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { AI_SUBJECT_TASKS } from '@/lib/ai/subject';
import { formatAlternativeMark, formatEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import { lineSourceLabel } from '@/lib/invoices/line-sources';
import { taxRateBasisPoints } from '@/lib/invoicing/calculate';
import { contentFormOf, liveContentFigures } from '@/lib/offers/content-form';
import type { CalculationFigures, OfferCalculation, PositionFigures } from '@/lib/offers/calculation';
import { positionNumbers } from '@/lib/offers/numbering';
import type { OfferCostedSection, OfferStatus } from '@/lib/offers/types';

/** Until the snapshot arrives only the identity is common to every status. */
export function OfferDetailSkeleton() {
  return <OfferDetailFrame />;
}

export function OfferActionsSkeleton({
  status,
  revised,
  ki,
}: {
  status: OfferStatus;
  revised: boolean;
  ki: boolean;
}) {
  const draft = status === 'entwurf';
  const sent = status === 'gesendet' && revised;
  const closed = status === 'abgelehnt' || status === 'zurueckgezogen';

  return (
    <div
      role="status"
      aria-label="Angebot wird geladen"
      className={closed ? 'sr-only' : 'flex flex-wrap items-center gap-2'}
    >
      {ki && (
        <ButtonSkeleton variant="outline">
          <svg />
          {AI_SUBJECT_TASKS.angebot.button}
        </ButtonSkeleton>
      )}
      {(draft || sent) && (
        <ButtonSkeleton size="sm" variant="outline">
          <svg />
          Bearbeiten
        </ButtonSkeleton>
      )}
      {draft && (
        <ButtonSkeleton variant="outline">
          <svg />
          Vorschau
        </ButtonSkeleton>
      )}
      {(sent || (draft && revised)) && (
        <>
          <ButtonSkeleton variant={draft ? 'outline' : 'default'}>
            <svg />
            Annahme erfassen
          </ButtonSkeleton>
          <ButtonSkeleton variant="outline">Ablehnung erfassen</ButtonSkeleton>
          <ButtonSkeleton variant="outline">Zurückziehen</ButtonSkeleton>
        </>
      )}
      {status === 'angenommen' && (
        <>
          <ButtonSkeleton>In Arbeit übernehmen</ButtonSkeleton>
          <ButtonSkeleton variant="outline">Annahme zurücknehmen</ButtonSkeleton>
        </>
      )}
    </div>
  );
}

function orderButtons() {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <IconButtonSkeleton />
      <IconButtonSkeleton />
      <IconButtonSkeleton />
    </div>
  );
}

const FIELDS = 'grid min-w-0 grid-cols-1 gap-4 md:gap-4.5';
const CONTROL = 'h-11 md:h-9';

type Line = OfferCostedSection['positions'][number];

function textBar(words: string, className = 'w-fit max-w-full text-sm') {
  return (
    <Skeleton className={className}>
      <span className="invisible">{words}</span>
    </Skeleton>
  );
}

// Tabular digits size the wrapping lines without sending amounts in the fallback.
function amountWidth(cents: number) {
  return formatEuroCents(cents).replace(/\d/g, '0');
}

function percentWidth(permille: number | null) {
  return permille === null ? '–' : formatMarginPercent(permille).replace(/\d/g, '0');
}

// The form adds one help line for the last fifth of a text field's character limit.
function countHint(text: string, limit: number) {
  const remaining = limit - text.length;
  if (remaining > limit / 5) return undefined;
  return remaining > 0 ? `Noch ${remaining} Zeichen` : 'Zeichenlimit erreicht';
}

function offerFieldPlaceholder(label: string, hint?: string) {
  return (
    <div className="grid min-w-0 grid-cols-1 self-start gap-1.5">
      {textBar(label, 'w-fit max-w-full text-action leading-normal font-medium')}
      <Skeleton className={CONTROL} />
      {hint && textBar(hint, 'w-fit text-xs leading-normal')}
    </div>
  );
}

function priceFields(
  line: Extract<Line, { kind: 'free' }>,
  figures: PositionFigures | null | undefined,
  hint?: string,
) {
  const costUnit = line.cost?.priceQuantity ?? line.priceQuantity;
  const margin = !figures
    ? '–'
    : figures.costCents === null
      ? `Ohne Kosten · Marge ${amountWidth(figures.saleCents)} (ganzer Betrag)`
      : `Kosten ${amountWidth(figures.costCents)} · Marge ${amountWidth(figures.marginCents ?? 0)}${figures.marginPermille === null ? '' : ` (${percentWidth(figures.marginPermille)})`}`;
  return (
    <>
      <FormPair>
        {offerFieldPlaceholder('Positionsart', hint)}
        {line.positionType.kind === 'alternative' && offerFieldPlaceholder('Alternative zu')}
      </FormPair>
      <div className="grid min-w-0 grid-cols-1 gap-4 wrap-anywhere hyphens-auto sm:gap-x-6 lg:grid-cols-5 lg:gap-y-4.5">
        {offerFieldPlaceholder('Menge')}
        {offerFieldPlaceholder('Einheit')}
        {offerFieldPlaceholder(
          line.priceQuantity === 1 ? 'Einzelpreis netto' : `Netto je ${line.priceQuantity}`,
        )}
        {offerFieldPlaceholder('MwSt.')}
        <div className="self-start lg:mt-8">
          <Skeleton className="ml-auto h-5 w-20" />
        </div>
        <div className="grid grid-cols-1 gap-y-4 lg:col-span-full lg:grid-cols-subgrid lg:gap-y-1.5">
          {offerFieldPlaceholder(costUnit === 1 ? 'Kosten netto' : `Kosten netto je ${costUnit}`)}
          {offerFieldPlaceholder('Aufschlag %')}
          {textBar(margin, 'ml-auto w-fit text-sm text-balance tabular-nums lg:col-span-3 lg:self-center')}
        </div>
      </div>
    </>
  );
}

function adjustmentFields(scope: Extract<Line, { kind: 'adjustment' }>['adjustment']['scope']) {
  return (
    <>
      <FormPair>
        {offerFieldPlaceholder('Art')}
        {offerFieldPlaceholder('Bezogen auf')}
      </FormPair>
      {scope === 'betrag' ? (
        <FormPair>
          {offerFieldPlaceholder('Betrag netto')}
          {offerFieldPlaceholder('MwSt.')}
        </FormPair>
      ) : (
        offerFieldPlaceholder('Prozent')
      )}
      <div>
        <Skeleton className="ml-auto h-5 w-20" />
      </div>
      {scope !== 'betrag' &&
        textBar(
          `Vom ${scope === 'titel' ? 'Titel' : 'ganzen Angebot'} zählen nur die normalen Positionen, keine Bedarfs- oder Alternativpositionen.`,
          'text-xs',
        )}
    </>
  );
}

function offerPositionPlaceholder(
  line: Line,
  index: number,
  figures: PositionFigures | null | undefined,
  hint?: string,
) {
  const remaining = countHint(line.description, 4000);
  return (
    <li key={index} className="grid min-w-0 grid-cols-1 gap-4 py-4 first:pt-0 last:pb-0 md:gap-4.5">
      <div className="min-w-0 space-y-1 wrap-anywhere">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-8" />
          {orderButtons()}
        </div>
        {line.kind === 'free' && (
          <>
            {line.source && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {textBar(`Aus ${lineSourceLabel(line.source)}`, 'min-w-0 break-words')}
                {line.source.archived &&
                  textBar('Archiviert', 'shrink-0 border px-2 py-0.5 text-xs font-medium')}
              </div>
            )}
            <Skeleton className="h-5 w-24" />
            {line.packageSource &&
              textBar(
                `Aus Leistungspaket „${line.packageSource.name}“, Fassung ${line.packageSource.version}`,
              )}
          </>
        )}
      </div>
      <FormPair>
        {offerFieldPlaceholder('Bezeichnung', countHint(line.name, 200))}
        <div className="min-w-0 space-y-2">
          <div className="grid min-w-0 grid-cols-1 gap-1.5">
            <Skeleton className="w-24 text-action leading-normal">&nbsp;</Skeleton>
            <Skeleton className="min-h-22 border border-transparent px-2.5 py-2 text-base leading-snug md:min-h-18.5 md:text-action">
              <span className="invisible whitespace-pre-wrap break-words">{line.description}</span>
            </Skeleton>
            {remaining && textBar(remaining, 'w-fit text-xs leading-normal')}
          </div>
          <Skeleton className="h-11 max-w-full sm:w-80 md:h-9" />
        </div>
      </FormPair>
      {line.kind === 'free' && priceFields(line, figures, hint)}
      {line.kind === 'adjustment' && adjustmentFields(line.adjustment.scope)}
    </li>
  );
}

function positionList(
  section: OfferCostedSection,
  sectionIndex: number,
  figures?: (PositionFigures | null)[],
) {
  if (!section.positions.length) return null;
  const numbers = positionNumbers(String(sectionIndex + 1), section.positions);
  return (
    <ol className="divide-y">
      {section.positions.map((line, index) => {
        const own = figures?.[index];
        const type = line.kind === 'free' ? line.positionType : null;
        let hint;
        if (type?.kind === 'bedarf') hint = 'Mit Preis angeboten, nicht in der Summe.';
        if (type?.kind === 'alternative') {
          const base = figures?.[type.alternativeTo - 1];
          const number = numbers[type.alternativeTo - 1];
          if (base && own && number) {
            const mark = formatAlternativeMark({ number, differenceCents: own.saleCents - base.saleCents });
            hint = mark.replace(/\d(?=[\d.,]* €)/g, '0') + '. Nicht in der Summe.';
          } else hint = 'Statt einer Normalposition angeboten, nicht in der Summe.';
        }
        return offerPositionPlaceholder(line, index, own, hint);
      })}
    </ol>
  );
}

function offerSectionFooterPlaceholder() {
  return (
    <div className={FIELDS}>
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        {['Position', 'Text', 'Nachlass oder Zuschlag'].map((label) => (
          <ButtonSkeleton key={label} size="sm" variant="outline">
            <svg />
            {label}
          </ButtonSkeleton>
        ))}
      </div>
      <FormPair>
        <Skeleton className={CONTROL} />
        <Skeleton className={CONTROL} />
      </FormPair>
      <Skeleton className={CONTROL} />
      <div>
        <Skeleton className="ml-auto h-5 w-40" />
      </div>
    </div>
  );
}

function offerFigurePlaceholder(
  label: string,
  figures: CalculationFigures,
  adjustments: boolean,
  index?: number,
) {
  const cells: [string, string][] = [['Kosten', amountWidth(figures.costCents)]];
  if (adjustments) cells.push(['Nachlass/Zuschlag', amountWidth(figures.adjustmentCents)]);
  cells.push(
    ['Verkauf netto', amountWidth(figures.saleCents)],
    ['Marge', amountWidth(figures.marginCents)],
    ['Marge %', percentWidth(figures.marginPermille)],
  );
  return (
    <div key={index} className={index === undefined ? 'space-y-2 border-t pt-3 font-semibold' : 'space-y-2'}>
      {textBar(label, 'w-fit max-w-full text-sm wrap-anywhere')}
      <div
        className={`grid grid-cols-1 gap-x-4 gap-y-1 text-sm wrap-anywhere tabular-nums ${adjustments ? 'sm:grid-cols-5' : 'sm:grid-cols-4'}`}
      >
        {cells.map(([term, value]) => (
          <div key={term} className="flex min-w-0 justify-between gap-2 sm:block">
            {textBar(term, 'w-fit max-w-full font-normal sm:ml-auto')}
            {textBar(value, 'w-fit max-w-full sm:ml-auto')}
          </div>
        ))}
      </div>
    </div>
  );
}

function calculationPlaceholder(
  sections: readonly OfferCostedSection[],
  calculation: OfferCalculation | undefined,
) {
  const adjustments = sections.some((section) =>
    section.positions.some((line) => line.kind === 'adjustment'),
  );
  const missing = calculation?.offer.withoutCost ?? 0;
  const outside = calculation?.outsideTotal ?? 0;
  return (
    <div className="not-first:mt-7.5">
      <Skeleton className="mb-3.5 h-5 w-24" />
      <div className={FIELDS}>
        {textBar('Nur für das Büro. Das Angebot zeigt keine Kosten.')}
        {calculation ? (
          <>
            {calculation.sections.map((row, i) =>
              offerFigurePlaceholder(`Titel ${i + 1} · ${sections[i]?.title ?? ''}`, row, adjustments, i),
            )}
            {offerFigurePlaceholder('Angebot gesamt', calculation.offer, adjustments)}
            {missing > 0 &&
              textBar(
                `Bei ${missing} ${missing === 1 ? 'Position' : 'Positionen'} fehlen die Kosten. Die Marge enthält deren ganzen Betrag.`,
              )}
            {outside > 0 &&
              textBar(
                outside === 1
                  ? '1 Bedarfs- oder Alternativposition zählt nicht mit.'
                  : `${outside} Bedarfs- und Alternativpositionen zählen nicht mit.`,
              )}
          </>
        ) : (
          textBar('Die Kalkulation erscheint, sobald jede Position lesbar ist.')
        )}
      </div>
    </div>
  );
}

/** Only the saved layout is known while the draft's provenance is still being read. */
export function OfferPositionsSkeleton({ sections }: { sections: readonly OfferCostedSection[] }) {
  // Use the editor's calculation for VAT rows, notes and digit widths. Keep its values off the page.
  const figures = liveContentFigures(contentFormOf(sections));
  const calculation = figures?.calculation;
  return (
    <div role="status" aria-label="Positionen werden geladen" style={AREA_COLUMN}>
      <div>
        <Skeleton className="mb-3.5 h-5 w-40" />
        {sections.length === 0 ? (
          textBar(
            'Noch keine Positionen. Das Angebot ist noch leer. Lege den ersten Titel an, zum Beispiel „Heizung“, und füge ihm Positionen hinzu.',
            'text-action',
          )
        ) : (
          <ol className="space-y-4">
            {sections.map((section, i) => (
              <li key={i} className={`${FIELDS} not-first:mt-7.5`}>
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    {offerFieldPlaceholder(`Titel ${i + 1}`, countHint(section.title, 200))}
                  </div>
                  {orderButtons()}
                </div>
                {positionList(section, i, calculation?.sections[i]?.positions)}
                {offerSectionFooterPlaceholder()}
              </li>
            ))}
          </ol>
        )}
        <ButtonSkeleton variant="outline" className="mt-4">
          <svg />
          Titel hinzufügen
        </ButtonSkeleton>
      </div>
      <div className="ml-auto w-full max-w-sm space-y-1 not-first:mt-7.5">
        {figures ? (
          <>
            <Skeleton className="h-5" />
            {figures.amounts.taxSubtotals.map((row) => (
              <Skeleton
                key={row.tax.category + taxRateBasisPoints(row.tax)}
                className="flex justify-between gap-4 text-sm tabular-nums"
              >
                <span className="invisible">{`USt. ${formatTaxRate(taxRateBasisPoints(row.tax))} auf ${amountWidth(row.basisCents)}`}</span>
                <span className="invisible shrink-0">{amountWidth(row.taxCents)}</span>
              </Skeleton>
            ))}
            <div className="border-t pt-1">
              <Skeleton className="h-5" />
            </div>
          </>
        ) : (
          textBar('Die Summen erscheinen, sobald jede Position lesbar ist.')
        )}
      </div>
      {calculationPlaceholder(sections, calculation)}
      <div className="mt-7 flex justify-end border-t pt-4">
        <ButtonSkeleton size="form-submit">
          <svg />
          Speichern
        </ButtonSkeleton>
      </div>
    </div>
  );
}
