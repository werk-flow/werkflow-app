'use client';

import { useState } from 'react';

import { KindSeriesBody } from '@/components/settings/invoice-settings-parts';
import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { InvoiceNumbering, KindSeries } from '@/lib/invoices/settings';
import { setInvoiceKindSeries } from '@/lib/invoices/settings-actions';
import { INVOICE_KIND_LABELS, INVOICE_KINDS } from '@/lib/invoices/types';
import { NOTHING_TO_SAVE } from '@/lib/settings/save-answers';

const MESSAGES: Readonly<Record<string, string>> = {
  organization_changed:
    'Du hast inzwischen die Organisation gewechselt. Lade die Seite neu, bevor du Einstellungen speicherst.',
  not_authorized: 'Nur Admins ordnen Rechnungsarten Nummernkreise zu.',
  invoice_series_inactive: 'Ein gewählter Nummernkreis ist nicht mehr aktiv. Lade die Seite neu.',
  save_failed: 'Die Zuordnung konnte nicht gespeichert werden. Bitte versuche es erneut.',
};

/** Which series each kind issues from; one series may serve several kinds. */
export function KindSeriesCard({
  organizationId,
  numbering,
  canEdit,
}: {
  organizationId: string;
  numbering: InvoiceNumbering;
  canEdit: boolean;
}) {
  const { showBanner } = useBanner();
  const [kinds, setKinds] = useState<KindSeries>(numbering.kinds);
  const [failure, setFailure] = useState<string | null>(null);
  const { run, isPending } = useServerAction(setInvoiceKindSeries);
  const choices = numbering.series
    .filter((series) => series.active)
    .map((series) => ({ value: series.id, label: series.name }));
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (JSON.stringify(kinds) === JSON.stringify(numbering.kinds)) {
      showBanner(NOTHING_TO_SAVE);
      return;
    }
    setFailure(null);
    const result = await run({ organizationId, kinds }).catch(() => null);
    if (!result?.success) {
      setFailure(describeFailure(result?.error ?? 'save_failed', MESSAGES, MESSAGES.save_failed ?? ''));
      return;
    }
    showBanner({ variant: 'success', message: 'Nummernkreise der Rechnungsarten gespeichert.' });
  };
  return (
    <Card>
      <SettingsCardHeading
        {...SETTINGS_CARDS.kindSeries}
        pending={<InlinePending active={isPending} label="Die Zuordnung wird gespeichert" />}
      />
      <form onSubmit={submit} noValidate>
        <KindSeriesBody
          fields={INVOICE_KINDS.map((kind) => (
            <Field key={kind} label={INVOICE_KIND_LABELS[kind]} htmlFor={`invoice-kind-series-${kind}`}>
              <SearchableSelect
                options={choices}
                value={kinds[kind]}
                onChange={(seriesId) => setKinds({ ...kinds, [kind]: seriesId })}
                placeholder="Bitte wählen"
                searchPlaceholder="Nummernkreis suchen…"
                emptyMessage="Kein aktiver Nummernkreis gefunden"
                disabled={!canEdit || isPending}
              />
            </Field>
          ))}
          save={
            canEdit && (
              <>
                <ErrorText>{failure}</ErrorText>
                <Button type="submit" pending={isPending} className="sm:ml-auto">
                  Speichern
                </Button>
              </>
            )
          }
        />
      </form>
    </Card>
  );
}
