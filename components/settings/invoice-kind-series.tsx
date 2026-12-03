'use client';

import { useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@/lib/action-messages';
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
  const choices = numbering.series.filter((series) => series.active);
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
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Nummernkreis je Rechnungsart
          <InlinePending active={isPending} label="Die Zuordnung wird gespeichert" />
        </CardTitle>
        <CardDescription>
          Jede Rechnung erhält ihre Nummer aus dem Nummernkreis ihrer Art. Eine Stornorechnung bleibt im
          Nummernkreis der Rechnung, die sie storniert.
        </CardDescription>
      </CardHeader>
      <form onSubmit={submit} noValidate>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {INVOICE_KINDS.map((kind) => (
            <Field key={kind} label={INVOICE_KIND_LABELS[kind]} htmlFor={`invoice-kind-series-${kind}`}>
              <Select
                disabled={!canEdit || isPending}
                value={kinds[kind]}
                onValueChange={(seriesId) => setKinds({ ...kinds, [kind]: seriesId })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Bitte wählen" />
                </SelectTrigger>
                <SelectContent>
                  {choices.map((series) => (
                    <SelectItem key={series.id} value={series.id}>
                      {series.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ))}
        </CardContent>
        {canEdit && (
          <CardFooter className="flex flex-col items-start gap-3 border-t sm:flex-row sm:items-center sm:justify-between">
            <ErrorText>{failure}</ErrorText>
            <Button type="submit" pending={isPending} className="sm:ml-auto">
              Speichern
            </Button>
          </CardFooter>
        )}
      </form>
    </Card>
  );
}
