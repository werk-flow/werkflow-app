import { expect, test } from 'bun:test';
import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { downloadFailure } from './download-failure';

test.each(['not_authenticated', 'no_active_org', 'not_authorized', 'invalid_input'] as const)(
  'download uses the shared %s sentence',
  (error) => {
    expect(downloadFailure({ error })).toBe(SHARED_FAILURE_MESSAGES[error]);
  },
);
const messages = {
  accounting_export_not_found: 'Diese Übergabe gibt es nicht mehr. Lade die Seite neu.',
  accounting_export_kind_not_supported:
    'Diese Übergabe enthält Zahlungen oder Rechnungen von Lieferanten. Dafür kann WerkFlow noch keine Datei erstellen.',
  accounting_export_totals_differ:
    'Die Dateien passen nicht zu den Kontrollsummen. Gib sie nicht weiter und melde das dem Support.',
  datev_values_refused:
    'DATEV würde einen Wert in dieser Übergabe ablehnen. Gib die Dateien nicht weiter und melde das dem Support.',
};
test.each(Object.entries(messages))(
  'download names %s without echoing values or diagnostics',
  (error, sentence) => {
    const refusals = [{ code: 'too_long', field: 'name', row: 0, value: 'Testwert' }];
    const failure = { error, file: 'accounts', refusals };
    expect(downloadFailure(failure)).toBe(sentence);
    expect(failure.refusals[0]?.row).toBe(0);
  },
);
test('failed transfer, unknown and unavailable downloads get a retry', () => {
  const errors = ['unavailable', 'load_failed', 'other'].map((error) => ({ error }));
  const retry = 'Die Dateien konnten nicht erstellt werden. Bitte versuche es erneut.';
  for (const failure of [null, {}, 'failed', ...errors]) expect(downloadFailure(failure)).toBe(retry);
});
