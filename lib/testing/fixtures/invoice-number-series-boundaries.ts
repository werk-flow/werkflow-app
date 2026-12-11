// The real number series and kind actions over the in-memory database: a field
// worker and Büro are refused before any database access, a form loaded for
// another organization saves nothing there, another organization's series is
// refused by the one database function the action calls, a malformed series
// never reaches it, and the Admin's save carries its own organization and
// actor. supabase/tests/invoice_number_series.sql proves the functions'
// refusals, grants and numbering.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const ownSeriesId = '97300000-0000-4000-8000-000000000001';
const foreignSeriesId = '97300000-0000-4000-8000-000000000009';
const values = {
  name: 'Kundendienst',
  numberPrefix: 'KD-',
  numberWithYear: false,
  numberMinDigits: 4,
  nextNumber: 501,
  numberYear: 2037,
  active: true,
};
const kindsOf = (seriesId: string) => ({
  rechnung: seriesId,
  anzahlungsrechnung: ownSeriesId,
  abschlagsrechnung: ownSeriesId,
  schlussrechnung: ownSeriesId,
});

const world = installActionWorld({});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));

const { deleteInvoiceNumberSeries, saveInvoiceNumberSeries, setInvoiceKindSeries } = await import(
  '@/lib/invoices/settings-actions'
);
const calls = (organizationId: string, seriesId: string) =>
  [
    ['saveInvoiceNumberSeries new', () => saveInvoiceNumberSeries({ organizationId, series: null, values })],
    [
      'saveInvoiceNumberSeries',
      () => saveInvoiceNumberSeries({ organizationId, series: { id: seriesId, expectedVersion: 1 }, values }),
    ],
    [
      'deleteInvoiceNumberSeries',
      () => deleteInvoiceNumberSeries({ organizationId, seriesId, expectedVersion: 1 }),
    ],
    ['setInvoiceKindSeries', () => setInvoiceKindSeries({ organizationId, kinds: kindsOf(seriesId) })],
  ] as const;

// Only an Admin changes series and kinds: a field worker and Büro reach nothing.
for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  await assertRefused(
    world,
    calls(ORGANIZATION_A, ownSeriesId),
    { success: false, error: 'not_authorized' },
    'none',
  );
}

// A form loaded for another organization than the active one saves nothing there.
signInAs(world, 'admin');
await assertRefused(
  world,
  calls(ORGANIZATION_B, ownSeriesId),
  { success: false, error: 'organization_changed' },
  'none',
);

// Another organization's series is refused by the one function call, with the code its function raises.
refuseForeignIds(world, new Map([[foreignSeriesId, 'invoice_series_not_found']]), {
  id: ownSeriesId,
  version: 2,
});
await assertRefused(
  world,
  [
    [
      'saveInvoiceNumberSeries foreign series',
      () =>
        saveInvoiceNumberSeries({
          organizationId: ORGANIZATION_A,
          series: { id: foreignSeriesId, expectedVersion: 1 },
          values,
        }),
    ],
    [
      'deleteInvoiceNumberSeries foreign series',
      () =>
        deleteInvoiceNumberSeries({
          organizationId: ORGANIZATION_A,
          seriesId: foreignSeriesId,
          expectedVersion: 1,
        }),
    ],
  ],
  { success: false, error: 'invoice_series_not_found' },
  'one-call',
);
refuseForeignIds(world, new Map([[foreignSeriesId, 'invoice_series_inactive']]));
await assertRefused(
  world,
  [
    [
      'setInvoiceKindSeries foreign series',
      () => setInvoiceKindSeries({ organizationId: ORGANIZATION_A, kinds: kindsOf(foreignSeriesId) }),
    ],
  ],
  { success: false, error: 'invoice_series_inactive' },
  'one-call',
);

// A prefix with a space, an empty name and a kind without a series id never reach the database.
await assertRefused(
  world,
  [
    [
      'a space in the prefix',
      () =>
        saveInvoiceNumberSeries({
          organizationId: ORGANIZATION_A,
          series: null,
          values: { ...values, numberPrefix: 'K D' },
        }),
    ],
    [
      'an empty name',
      () =>
        saveInvoiceNumberSeries({
          organizationId: ORGANIZATION_A,
          series: null,
          values: { ...values, name: ' ' },
        }),
    ],
    [
      'a kind without a series id',
      () =>
        setInvoiceKindSeries({
          organizationId: ORGANIZATION_A,
          kinds: { ...kindsOf(ownSeriesId), schlussrechnung: 'keine' },
        }),
    ],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

// The Admin's writes carry the own organization and actor, and the kinds' save each kind's own series,
// so a kind left out or two kinds exchanged fail here.
const distinctKinds = {
  rechnung: '97300000-0000-4000-8000-000000000011',
  anzahlungsrechnung: '97300000-0000-4000-8000-000000000012',
  abschlagsrechnung: '97300000-0000-4000-8000-000000000013',
  schlussrechnung: '97300000-0000-4000-8000-000000000014',
};
refuseForeignIds(world, new Map(), { id: ownSeriesId, version: 2 });
world.rpcCalls.length = 0;
assert.deepEqual(await saveInvoiceNumberSeries({ organizationId: ORGANIZATION_A, series: null, values }), {
  success: true,
  id: ownSeriesId,
  version: 2,
});
assert.deepEqual(await setInvoiceKindSeries({ organizationId: ORGANIZATION_A, kinds: distinctKinds }), {
  success: true,
});
assert.deepEqual(
  world.rpcCalls.map((call) => [
    call.name,
    call.args.p_organization_id,
    call.args.p_actor_id,
    call.args.p_series_id ?? null,
    call.args.p_kinds ?? null,
  ]),
  [
    ['save_invoice_number_series', ORGANIZATION_A, CALLER_ID, null, null],
    ['set_invoice_kind_series', ORGANIZATION_A, CALLER_ID, null, distinctKinds],
  ],
);
