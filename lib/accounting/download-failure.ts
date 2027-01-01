import { describeFailure } from '@werkflow/copy/action-messages';

const retry = 'Die Dateien konnten nicht erstellt werden. Bitte versuche es erneut.';
const messages = {
  accounting_export_not_found: 'Diese Übergabe gibt es nicht mehr. Lade die Seite neu.',
  accounting_export_kind_not_supported:
    'Diese Übergabe enthält Zahlungen oder Rechnungen von Lieferanten. Dafür kann WerkFlow noch keine Datei erstellen.',
  accounting_export_totals_differ:
    'Die Dateien passen nicht zu den Kontrollsummen. Gib sie nicht weiter und melde das dem Support.',
  datev_values_refused:
    'DATEV würde einen Wert in dieser Übergabe ablehnen. Gib die Dateien nicht weiter und melde das dem Support.',
  load_failed: retry,
};

/** Pass the JSON failure or null on transfer failure. Diagnostics stay on the response. */
export function downloadFailure(failure: unknown): string {
  if (!failure || typeof failure !== 'object' || !('error' in failure) || typeof failure.error !== 'string')
    return retry;
  return describeFailure(failure.error, messages, retry);
}
