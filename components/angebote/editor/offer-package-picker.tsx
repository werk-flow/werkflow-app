'use client';

import { useState } from 'react';

import type { OfferPickHandler } from './offer-content-editor';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { packagePositionForms, type PositionForm } from '@/lib/offers/content-form';
import { readOfferPackage } from '@/lib/price-catalog/package-actions';
import type { PackageInsert, PackageSkipReason } from '@/lib/price-catalog/packages';

const FAILED = 'Das Leistungspaket konnte nicht übernommen werden. Bitte versuche es erneut.';
// A reason of the Paket or the offer; any other failure may pass on a second try.
const MESSAGES: Readonly<Record<string, string>> = {
  package_not_found: 'Dieses Leistungspaket gibt es nicht mehr. Wähle ein anderes.',
  package_archived: 'Dieses Leistungspaket ist archiviert und lässt sich nicht mehr übernehmen.',
  offer_not_found: 'Das Angebot gibt es nicht mehr.',
  offer_not_editable: 'Das Angebot ist kein Entwurf mehr. Seine Positionen kannst du nicht mehr ändern.',
};

const SKIP_REASONS: Record<PackageSkipReason, string> = {
  archived: 'archiviert',
  unpriced: 'heute ohne Verkaufspreis',
  tax_rate: 'mit einem Steuersatz, den das Angebot nicht kennt',
  not_found: 'nicht mehr vorhanden',
};

/** „Nicht übernommen: „Dichtungssatz Brenner“ (archiviert).“ */
function skippedSentence(insert: PackageInsert): string | null {
  if (insert.skipped.length === 0) return null;
  const names = insert.skipped.map((entry) => `„${entry.name}“ (${SKIP_REASONS[entry.reason]})`).join(', ');
  return `Nicht übernommen: ${names}.`;
}

/**
 * „Leistungspaket einfügen“ under a Titel: the server prices the Paket's
 * newest version for the offer's customer on today's date, and every line it
 * could price becomes a Position of the Titel at once, or none does. A line
 * whose article or Leistung is archived, or has no price today, is left out
 * and named. The office can change every value before it saves.
 */
export function OfferPackagePicker({
  offerId,
  id,
  label,
  onPick,
  onAdd,
  disabled,
}: {
  offerId: string;
  id: string;
  /** The accessible name, naming the Titel, because every Titel has one. */
  label: string;
  /** Holds the editor's text while the Paket is priced; answers its release. */
  onPick: OfferPickHandler;
  onAdd: (positions: PositionForm[]) => void;
  disabled: boolean;
}) {
  const [picked, setPicked] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [retryId, setRetryId] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const search = useJobEntityOptions({ kind: 'offer-packages' }, picked ? [picked] : []);

  const add = (packageId: string) => {
    if (!packageId) return;
    setPicked(packageId);
    const release = onPick(
      'package',
      search.options.find((option) => option.value === packageId)?.label ?? 'Leistungspaket',
    );
    void run(async () => {
      setNotice(null);
      setRetryId(null);
      const result = await readOfferPackage({ offerId, packageId }).catch(() => null);
      // A pick made while this one was read stays picked.
      setPicked((current) => (current === packageId ? '' : current));
      if (!result?.success) {
        release(result ? describeFailure(result.error, MESSAGES, FAILED) : FAILED);
        if (!result || !Object.hasOwn(MESSAGES, result.error)) setRetryId(packageId);
        return;
      }
      const skipped = skippedSentence(result);
      if (result.lines.length === 0) {
        release(`Aus „${result.source.name}“ ließ sich keine Position übernehmen. ${skipped ?? ''}`.trim());
        return;
      }
      const batch = crypto.randomUUID();
      onAdd(packagePositionForms(result, (index) => `package-${batch}-${String(index)}`));
      setNotice(skipped);
    });
  };

  return (
    <div className="min-w-0 space-y-1">
      <Field density="form" label={label} htmlFor={id} hideLabel>
        <div className="flex items-center gap-2">
          <SearchableSelect
            id={id}
            ariaLabel={label}
            value={picked}
            onChange={add}
            options={search.options}
            onSearchChange={search.onSearchChange}
            loading={search.loading}
            loadFailure={search.loadFailure}
            onLoadMore={search.onLoadMore}
            disabled={disabled || isPending}
            placeholder="Leistungspaket einfügen…"
            searchPlaceholder="Name…"
            emptyMessage="Kein Leistungspaket gefunden"
          />
          <InlinePending active={isPending} label="Preise werden übernommen" />
        </div>
      </Field>
      {notice && <p className="text-sm wrap-anywhere text-warning-text">{notice}</p>}
      {retryId && (
        <Button type="button" variant="outline" size="sm" onClick={() => add(retryId)} disabled={disabled}>
          Erneut versuchen
        </Button>
      )}
    </div>
  );
}
