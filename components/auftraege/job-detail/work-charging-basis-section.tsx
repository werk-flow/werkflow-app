'use client';

import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';

import { InvoiceFromWorkButton } from '@/components/auftraege/billing/invoice-from-work-button';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { TextLink } from '@/components/ui/text-link';
import { useHydrated } from '@/hooks/use-hydrated';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { billingReviewHref } from '@/lib/orders/billing-types';
import {
  CHARGING_BASIS_KIND_LABELS,
  ORDER_CHANNEL_LABELS,
  type ChargingBasisVersion,
  type ChargingPricing,
  type WorkChargingBases,
} from '@/lib/orders/charging-basis';
import { discountText } from '@/lib/price-catalog/customer-conditions';
import type { WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { SkontoTermsLine } from './work-skonto-terms';

// Only the office records a basis, and the field worker's job list prefetches the job page's
// code, so a static import put this form into every field cold start (`lab.field.cold-start`).
const lazyChargingBasisDialog = lazyDialog(() =>
  import('./work-charging-basis-dialog').then((mod) => mod.WorkChargingBasisDialog),
);

/**
 * Whether the work holds an order from an accepted offer, `project` for a job
 * whose project holds one: `unknown` while the order read failed.
 */
type WorkOrderState = 'none' | 'present' | 'project' | 'unknown';

/**
 * „Abrechnungsgrundlage“ of a job or project for Admin and Büro: the newest
 * version is the work's order baseline, the older ones stay readable below
 * it. Only work confirmed without an order records one, and reviews and bills
 * by it („Abrechnung prüfen“, „Alles Offene abrechnen“). Work with an order has
 * its Auftragsumfang instead, and versions it kept from before read as
 * superseded; while the order read failed, the versions show without an
 * action and the orders section reports the failure.
 */
export function WorkChargingBasisSection({
  target,
  bases,
  order,
}: {
  target: WorkLeadTarget;
  bases: WorkChargingBases;
  order: WorkOrderState;
}) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  if (bases === 'failed') {
    return <RegionLoadError title="Die Abrechnungsgrundlage konnte nicht geladen werden" />;
  }
  const [current, ...earlier] = bases.versions;
  if (order !== 'none' && !current) return null;
  return (
    <section aria-labelledby="work-charging-basis-title" className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SectionTitle id="work-charging-basis-title" className="mr-auto">
          Abrechnungsgrundlage
        </SectionTitle>
        {order === 'none' && current && (
          <>
            <TextLink href={billingReviewHref(target)}>Abrechnung prüfen</TextLink>
            <InvoiceFromWorkButton work={target} />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hydrated}
              onClick={() => setOpen(true)}
              onPointerEnter={lazyChargingBasisDialog.preload}
              onFocus={lazyChargingBasisDialog.preload}
            >
              <Pencil className="size-4" />
              Ändern
            </Button>
          </>
        )}
        {/* The steps saved before the project's order superseded the version stay open for corrections. */}
        {order === 'project' && current && (
          <TextLink href={billingReviewHref(target)}>Abrechnung prüfen</TextLink>
        )}
      </div>
      {current ? (
        <ChargingBasisVersions
          current={current}
          earlier={earlier}
          superseded={order === 'present' || order === 'project'}
        />
      ) : (
        <NoChargingBasis disabled={!hydrated} onRecord={() => setOpen(true)} />
      )}
      {open && (
        <lazyChargingBasisDialog.Dialog
          open
          onOpenChange={setOpen}
          target={target}
          newest={{ version: current?.version ?? 0, skontoTiers: current?.skontoTiers ?? [] }}
        />
      )}
    </section>
  );
}

/** The newest version, the earlier ones in a disclosure, and whether an order superseded them. */
function ChargingBasisVersions({
  current,
  earlier,
  superseded,
}: {
  current: ChargingBasisVersion;
  earlier: readonly ChargingBasisVersion[];
  superseded: boolean;
}) {
  return (
    <div className="space-y-3 rounded-lg border bg-card p-4 text-sm">
      {superseded && (
        <p className="text-muted-foreground">
          Abgelöst durch den Auftragsumfang aus dem angenommenen Angebot. Die erfassten Fassungen bleiben
          lesbar.
        </p>
      )}
      <ChargingBasisVersionView version={current} />
      {earlier.length > 0 && (
        <FormDisclosure label={`Frühere Fassungen (${earlier.length})`}>
          <ol className="space-y-3">
            {earlier.map((version) => (
              <li key={version.id} className="rounded-md border p-3">
                <ChargingBasisVersionView version={version} />
              </li>
            ))}
          </ol>
        </FormDisclosure>
      )}
    </div>
  );
}

/**
 * One version: its kind with the rates or the Festpreis, its „Skonto für
 * Anzahlung“, who ordered it when and how, and who recorded it.
 */
function ChargingBasisVersionView({ version }: { version: ChargingBasisVersion }) {
  const { basis } = version;
  return (
    <div className="space-y-2 wrap-anywhere">
      <p className="font-medium">
        {basis.kind === 'festpreis'
          ? `Festpreis ${formatEuroCents(basis.fixedPriceCents)} netto`
          : CHARGING_BASIS_KIND_LABELS.nach_aufwand}
        <span className="font-normal text-muted-foreground">{` · Fassung ${version.version}`}</span>
      </p>
      {basis.kind === 'festpreis' ? (
        <p className="whitespace-pre-line">{basis.fixedPriceText}</p>
      ) : (
        <ChargingRates pricing={basis.pricing} />
      )}
      <SkontoTermsLine tiers={version.skontoTiers} />
      <p>
        {`Beauftragt von ${version.orderedByName} am ${formatGermanDate(version.orderedOn)} per ${ORDER_CHANNEL_LABELS[version.orderChannel]}`}
      </p>
      {version.note && <p className="whitespace-pre-line text-muted-foreground">{version.note}</p>}
      {version.reason && <p>{`Grund der Änderung: ${version.reason}`}</p>}
      <p className="text-muted-foreground">
        {`Erfasst am ${formatBerlin(version.recordedAt, 'date')}`}
        {version.recordedBy ? ` von ${version.recordedBy}` : ''}
      </p>
    </div>
  );
}

/** The frozen rates and the material discount, each with where its price came from; also a Nachtrag's „nach Aufwand“. */
export function ChargingRates({ pricing }: { pricing: ChargingPricing }) {
  const { condition } = pricing;
  return (
    <div className="space-y-1">
      {pricing.rates.length === 0 ? (
        <p className="text-muted-foreground">
          Du hast keine Sätze für Arbeit oder Anfahrt aus dem Katalog vereinbart.
        </p>
      ) : (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
          {pricing.rates.map((rate) => (
            <div key={rate.leistungId} className="contents">
              <dt>
                {rate.name} <span className="text-muted-foreground">{rate.number}</span>
              </dt>
              <dd className="text-right tabular-nums">
                {`${formatEuroCents(rate.priceCents)} je ${rate.unitLabel}`}
                {rate.listPriceCents !== null && rate.priceCents !== rate.listPriceCents && (
                  <span className="block text-xs text-muted-foreground">
                    {`Liste ${formatEuroCents(rate.listPriceCents)}`}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p>
        {pricing.materialDiscountTenths > 0
          ? `Material: ${discountText(pricing.materialDiscountTenths)} % Nachlass auf den Listenpreis`
          : 'Material zum Listenpreis'}
      </p>
      <p className="text-muted-foreground">
        {condition
          ? `Nach Kundenkondition Version ${condition.version}, gültig ab ${formatGermanDate(condition.validFrom)}`
          : 'Ohne Kundenkondition: Listenpreise'}
      </p>
    </div>
  );
}

/** No charging basis yet: the section says why it matters, and recording one is a section action. */
function NoChargingBasis({ disabled, onRecord }: { disabled: boolean; onRecord: () => void }) {
  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <EmptyState
        size="compact"
        title="Keine Abrechnungsgrundlage erfasst."
        reason="Ohne angenommenes Angebot sagt sie, wonach diese Arbeit abgerechnet wird."
        nextStep="Erfasse sie, bevor du abrechnest."
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={onRecord}
        onPointerEnter={lazyChargingBasisDialog.preload}
        onFocus={lazyChargingBasisDialog.preload}
      >
        <Plus className="size-4" />
        Abrechnungsgrundlage erfassen
      </Button>
    </div>
  );
}
