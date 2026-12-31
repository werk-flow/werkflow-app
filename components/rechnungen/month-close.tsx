import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { RecordStep } from '@/components/shared/record-groups';
import { useBanner } from '@/components/ui/banner';
import { ErrorText } from '@/components/ui/error-text';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { untilPageLeaves, useServerAction } from '@/hooks/use-server-action';
import { closeAccountingMonth } from '@/lib/accounting/month-actions';
import type { MonthRead } from '@/lib/accounting/month-read';
import { formatBerlin } from '@/lib/utils';
import { accountingMonthHref } from '@/lib/accounting/months';

export const monthCloseMessages = {
  unchanged: 'Es hat sich noch nichts geändert. Ändere zuerst, was die Steuerberatung bemängelt hat.',
  accounting_export_not_rejected: 'Jemand hat diese Übergabe inzwischen geändert. Lade die Seite neu.',
  accounting_export_not_found: 'Diese Übergabe gibt es nicht mehr. Lade die Seite neu.',
  accounting_export_changed: 'Seit deiner Prüfung hat sich etwas geändert. Prüfe den Monat noch einmal.',
  accounting_export_blocked: 'Inzwischen ist wieder etwas offen. Sieh dir die Punkte an.',
  accounting_export_empty: 'In diesem Monat gibt es nichts zu übergeben.',
  accounting_mapping_missing: 'Trag zuerst die Konten ein.',
  accounting_export_kind_not_supported:
    'Diese Übergabe enthält Zahlungen oder Rechnungen von Lieferanten. Dafür kann WerkFlow noch keine Datei erstellen.',
  accounting_export_too_large:
    'Der Monat hat zu viele Buchungen für eine Datei. Bitte melde das dem Support.',
};
const failed = 'Der Monat konnte nicht abgeschlossen werden. Bitte versuche es erneut.';

export function useMonthClose(month: string, read: MonthRead | null, stale: boolean) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const attempt = usePayloadAttemptKey();
  // Realtime can report an empty month while the response to our own close is still missing.
  const [pressed, setPressed] = useState<Exclude<MonthRead, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = pressed ?? read;
  const { isPending, run } = useServerAction(async () => {
    if (!shown || typeof shown === 'string' || shown.closeBlocker) return;
    const { organizationId, fingerprint } = shown;
    setPressed(shown);
    setError(null);
    const result = await closeAccountingMonth({
      organizationId,
      fingerprint,
      ...(shown.replaces_export_id && { replacesExportId: shown.replaces_export_id }),
      month,
      attemptKey: attempt.keyFor(fingerprint),
    }).catch(() => null);
    if (result?.success) {
      attempt.settle();
      setPressed(null);
      router.replace(accountingMonthHref(result.month, result.export_id));
      return untilPageLeaves();
    }
    const code = result?.error ?? 'update_failed';
    if (code === 'update_failed') {
      setError(
        'Es kam keine Antwort. Drück noch einmal auf „Abschließen“, doppelt abgeschlossen wird nichts.',
      );
      return;
    }
    attempt.settle();
    setPressed(null);
    showBanner({ variant: 'error', message: describeFailure(code, monthCloseMessages, failed) });
  });
  let step: RecordStep | undefined;
  if (shown && typeof shown !== 'string' && !shown.closeBlocker) {
    const title = formatBerlin(shown.period_from, 'monthYear');
    const count = shown.document_count;
    const fixed = count === 1 ? 'Danach steht der Beleg fest.' : `Danach stehen die ${count} Belege fest.`;
    step = {
      title: title + ' abschließen',
      detail: `${fixed} Kommt später noch ein Beleg für ${title.split(' ')[0]} dazu, machst du eine weitere Übergabe.`,
      action: {
        id: 'close',
        label: 'Abschließen',
        icon: Check,
        onClick: () => void run(),
        pending: isPending,
        disabled: stale && !pressed,
      },
      feedback: <ErrorText>{error}</ErrorText>,
    };
  }
  // An unanswered close is repeated as it was sent, so newer data that failed to load doesn't matter.
  return { shown, step, replay: pressed !== null };
}
