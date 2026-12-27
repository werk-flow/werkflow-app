'use client';

import dynamic from 'next/dynamic';

import {
  KINDS_GROUP,
  KINDS_PLACEHOLDER,
  KINDS_READ_GROUP,
  KINDS_SUBMIT,
} from '@/components/settings/invoice-settings-parts';
import { useSavedValues } from '@/components/settings/use-saved-values';
import type { FormGroupProps } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { InvoiceNumbering } from '@/lib/invoices/settings';
import { setInvoiceKindSeries } from '@/lib/invoices/settings-actions';
import { INVOICE_KINDS } from '@/lib/invoices/types';
import { NOTHING_TO_SAVE } from '@/lib/settings/save-answers';

// The fields' SearchableSelect loads in its own chunk group. Imported
// statically, it made Turbopack regroup the chunks the Mitarbeiter settings and
// the Inventar page share: one script more on each (audit:lab:office).
const KindSeriesFields = dynamic(
  () => import('./invoice-kind-series-fields').then((mod) => mod.KindSeriesFields),
  { loading: () => KINDS_PLACEHOLDER },
);

const MESSAGES: Readonly<Record<string, string>> = {
  organization_changed:
    'Du hast inzwischen die Organisation gewechselt. Lade die Seite neu, bevor du Einstellungen speicherst.',
  not_authorized: 'Nur Admins ordnen Rechnungsarten Nummernkreise zu.',
  invoice_series_inactive: 'Ein gewählter Nummernkreis ist nicht mehr aktiv. Lade die Seite neu.',
  save_failed: 'Die Zuordnung konnte nicht gespeichert werden. Bitte versuche es erneut.',
};

/** Which series each kind issues from: the Admin's form, Büro's values to read. */
export function useKindSeriesGroup({
  organizationId,
  numbering,
  canEdit,
  stale,
}: {
  organizationId: string;
  numbering: InvoiceNumbering;
  canEdit: boolean;
  stale: boolean;
}): FormGroupProps<typeof KINDS_GROUP.id> {
  const { showBanner } = useBanner();
  const saved = JSON.stringify(numbering.kinds);
  const { values, change } = useSavedValues<{ kinds: InvoiceNumbering['kinds']; failure: string | null }>(
    `${organizationId}:${canEdit}:${saved}`,
    () => ({ kinds: numbering.kinds, failure: null }),
  );
  const active = numbering.series.filter((series) => series.active);
  // A series can disappear while another assignment is still being edited.
  let kinds = values.kinds;
  for (const kind of INVOICE_KINDS) {
    if (kinds[kind] !== numbering.kinds[kind] && !active.some((series) => series.id === kinds[kind])) {
      kinds = { ...kinds, [kind]: numbering.kinds[kind] };
    }
  }
  if (kinds !== values.kinds) change({ kinds });
  const { run, isPending } = useServerAction(setInvoiceKindSeries);
  const submit = async () => {
    if (JSON.stringify(kinds) === saved) {
      showBanner(NOTHING_TO_SAVE);
      return;
    }
    change({ failure: null });
    const result = await run({ organizationId, kinds }).catch(() => null);
    if (!result?.success) {
      change({
        failure: describeFailure(result?.error ?? 'save_failed', MESSAGES, MESSAGES.save_failed ?? ''),
      });
      return;
    }
    showBanner({ variant: 'success', message: 'Nummernkreise der Rechnungsarten gespeichert.' });
  };
  // The options live outside the inert group. Close them on a failed read without resetting the draft.
  const fields = (
    <KindSeriesFields
      key={stale ? 'stale' : 'current'}
      series={active}
      kinds={kinds}
      disabled={!canEdit || isPending}
      onChange={(part) => {
        if (!stale) change({ kinds: { ...kinds, ...part } });
      }}
    />
  );
  if (!canEdit) return { ...KINDS_READ_GROUP, state: { kind: 'read', content: fields } };
  return {
    ...KINDS_GROUP,
    state: {
      kind: 'ready',
      sections: [{ fields }],
      submit: { ...KINDS_SUBMIT, pending: isPending, pendingLabel: 'Speichert…' },
      error: values.failure,
      onSubmit: () => void submit(),
    },
  };
}
