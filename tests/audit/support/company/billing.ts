import { randomUUID } from 'node:crypto';
import { EMPTY_COMPANY_PROFILE_DETAILS } from '../../../../lib/company-profile/profile';
import { draftAmounts, storedDraftLines } from '../../../../lib/invoices/amounts';
import type { InvoiceLineValues } from '../../../../lib/invoices/types';
import { chargingInputsSchema, resolveChargingPricing } from '../../../../lib/orders/charging-basis';
import { shiftIsoDateByDays } from '../../../../lib/personnel/types';
import { toJson } from '../../../../lib/supabase/json';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { invoiceFixtureField, setInvoiceReleaseRequiredDirectly } from '../../../golden/support/db/invoices';
import { day, type CompanySeed } from './records';
import { recordedSince } from './time';

/** What is billed: a job charged by effort, an issued invoice, one that waits for its release, and a draft. */
export async function seedBilling(seed: CompanySeed): Promise<void> {
  await recordChargingBasis(seed);
  await issue(seed, await draft(seed, ISSUED), 'gestellt');
  for (const [key, name, price] of [
    ['unversendet', 'Eckventile erneuern', 12800],
    ['storniert', 'Spiegelschrank anschließen', 9800],
  ] as const) {
    const id = await draft(seed, {
      ...ISSUED,
      job: null,
      service: daysAgo(4),
      lines: [line(name, '1', 'flat_rate', price)],
    });
    await issue(seed, id, key);
  }
  await seedFixedPriceSteps(seed);
  await setInvoiceReleaseRequiredDirectly(seed.organizationId, true);
  for (const invoice of SUBMITTED) await submit(seed, await draft(seed, invoice));
  const waiting = seed.records.add('invoice', 'wartet', await draft(seed, UNUSUAL));
  await submit(seed, waiting);
  const returned = seed.records.add(
    'invoice',
    'zurueck',
    await draft(seed, {
      ...DRAFT,
      job: null,
      service: daysAgo(7),
      lines: [line('Druckprüfung', '1', 'flat_rate', 9300)],
    }),
  );
  await submit(seed, returned);
  await seed.admin
    .rpc('return_invoice', {
      p_organization_id: seed.organizationId,
      p_actor_id: seed.ownerId,
      p_invoice_id: returned,
      p_expected_version: 3,
      p_attempt_key: randomUUID(),
      p_note: 'Bitte die Nummer des Prüfprotokolls ergänzen.',
    })
    .throwOnError();
  seed.records.add('invoice', 'entwurf', await draft(seed, DRAFT));
}

/** The night call to the burst pipe, ordered by telephone and charged by effort. */
async function recordChargingBasis(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId, records, today } = seed;
  const jobId = records.id('job', 'rohrbruch');
  const { data: inputs } = await admin
    .rpc('get_work_charging_inputs', {
      p_organization_id: organizationId,
      p_kind: 'job',
      p_work_id: jobId,
      p_on_date: today,
    })
    .throwOnError();
  await admin
    .rpc('record_work_charging_basis', {
      p_actor_id: officeId,
      p_organization_id: organizationId,
      p_work_kind: 'job',
      p_work_id: jobId,
      p_expected_version: 0,
      p_attempt_key: randomUUID(),
      p_kind: 'nach_aufwand',
      p_ordered_by_name: 'Jakob Brandstetter',
      p_ordered_on: today,
      p_order_channel: 'telefon',
      p_note: 'Notdienst, Zuschlag am Telefon angekündigt.',
      p_pricing: toJson(resolveChargingPricing(chargingInputsSchema.parse(inputs))),
    })
    .throwOnError();
}

const daysAgo =
  (days: number): Invoice['service'] =>
  (seed) => [day(seed, -days), day(seed, -days)];

/** From the first recorded week to the job's last visit in the calendar, on that weekday of last week. */
const untilLastWeek =
  (weekday: number): Invoice['service'] =>
  (seed) => [recordedSince(seed), shiftIsoDateByDays(seed.monday, weekday - 7)];

type Invoice = {
  customer: string;
  /** The job it bills. */
  job: string | null;
  /** The first and last day of the work, as the reports and the clock have it. */
  service: (seed: CompanySeed) => readonly [from: string, to: string];
  reference?: string;
  opening: string;
  lines: readonly InvoiceLineValues[];
};

const line = (
  name: string,
  quantity: string,
  unit: string,
  unitPriceCents: number,
  description = '',
): InvoiceLineValues => ({
  name,
  description,
  quantity,
  unit,
  unitPriceCents,
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
});

const THANKS = 'Vielen Dank für den Auftrag. Wir berechnen die folgenden Leistungen:';

const ISSUED: Invoice = {
  customer: 'hartmann',
  job: 'rohinstallation',
  service: untilLastWeek(4),
  opening: THANKS,
  lines: [
    line('Rohinstallation Dusche, WC und Waschtisch', '1', 'flat_rate', 286_000),
    line('Vorwandelement für WC mit Spülkasten', '1', 'piece', 34_900),
    line('Zusätzlicher Anschluss für die Waschmaschine', '3.5', 'hour', 7400),
  ],
};

const SUBMITTED: readonly Invoice[] = [
  {
    customer: 'brandstetter',
    job: 'oelheizung',
    service: daysAgo(16),
    opening: THANKS,
    lines: [
      line('Wartung Ölheizung mit Messprotokoll', '1', 'flat_rate', 21_900),
      line('Düse und Filtereinsatz', '1', 'piece', 4850),
      line('Anfahrt im Stadtgebiet', '1', 'flat_rate', 4500),
    ],
  },
  {
    customer: 'sonnenhang',
    job: 'demontage',
    service: untilLastWeek(0),
    reference: 'Abruf 4711-07',
    opening: 'Wir berechnen die Demontage der alten Heizzentrale nach Abruf:',
    lines: [
      line('Gaskessel demontieren und entsorgen', '2', 'piece', 148_000),
      line('Verteiler und Rohrleitungen zurückbauen', '38', 'hour', 7400),
      line('Container und Entsorgungsnachweis', '1', 'flat_rate', 62_500),
    ],
  },
];

/** The credit in it makes it stand out in the release list. */
const UNUSUAL: Invoice = {
  customer: 'kita',
  job: 'waschrinnen',
  service: daysAgo(12),
  opening: THANKS,
  lines: [
    line('Waschrinne für Kinder mit drei Zapfstellen', '2', 'piece', 94_500),
    line('Montage und Anschluss', '14', 'hour', 7400),
    line('Gutschrift für den zurückgegebenen Mischer', '-1', 'piece', 18_600),
  ],
};

const DRAFT: Invoice = {
  customer: 'nowak',
  job: 'therme',
  service: daysAgo(0),
  opening: THANKS,
  lines: [
    line('Wartung Gas-Brennwertgerät bis 25 kW mit Messprotokoll', '1', 'flat_rate', 18_900),
    line('Siphon und Dichtungssatz', '1', 'piece', 3640, 'Nach der Wartung getauscht'),
    line('Anfahrt im Stadtgebiet', '1', 'flat_rate', 4500),
    line('Monteurstunde für die Einstellung der Regelung', '0.75', 'hour', 7400),
  ],
};

const author = (seed: CompanySeed) => ({
  p_actor_id: seed.officeId,
  p_organization_id: seed.organizationId,
});

async function draft(
  seed: CompanySeed,
  { customer, job, service, reference, opening, lines }: Invoice,
): Promise<string> {
  const { data: id } = await seed.admin
    .rpc(
      'create_invoice',
      rpcArgs('create_invoice', {
        ...author(seed),
        p_attempt_key: randomUUID(),
        p_client_id: seed.records.id('customer', customer),
        p_work_kind: job ? 'job' : null,
        p_work_id: job ? seed.records.id('job', job) : null,
      }),
    )
    .throwOnError();
  const amounts = draftAmounts(lines);
  const [serviceStart, serviceEnd] = service(seed);
  await seed.admin
    .rpc('save_invoice_draft', {
      ...author(seed),
      p_invoice_id: id,
      p_expected_version: 1,
      p_attempt_key: randomUUID(),
      p_terms: {
        serviceStart,
        serviceEnd,
        paymentDueDays: 14,
        discountDays: null,
        discountBasisPoints: null,
        orderReference: reference ?? '',
        buyerReference: '',
        openingText: opening,
        closingText: 'Bitte überweisen Sie den Betrag innerhalb von 14 Tagen.',
      },
      p_lines: storedDraftLines(lines, amounts),
      p_totals: amounts.totals,
    })
    .throwOnError();
  return id;
}

async function submit(seed: CompanySeed, invoiceId: string): Promise<void> {
  await seed.admin
    .rpc('submit_invoice', {
      ...author(seed),
      p_invoice_id: invoiceId,
      p_expected_version: 2,
      p_attempt_key: randomUUID(),
    })
    .throwOnError();
}

async function issue(
  seed: CompanySeed,
  invoiceId: string,
  key: 'gestellt' | 'unversendet' | 'storniert',
): Promise<void> {
  const { admin, organizationId, today } = seed;
  const { data: series } = await admin
    .rpc('get_invoice_settings', { p_organization_id: organizationId })
    .throwOnError();
  const { data: issued } = await admin
    .rpc('issue_invoice', {
      ...author(seed),
      p_invoice_id: invoiceId,
      p_expected_version: 2,
      p_attempt_key: randomUUID(),
      p_snapshot: {
        organizationName: 'Kirsch & Kirsch Wasser und Wärme GmbH',
        profile: {
          ...EMPTY_COMPANY_PROFILE_DETAILS,
          companyName: 'Kirsch & Kirsch Wasser und Wärme GmbH',
          street: 'Werkstraße 18',
          postalCode: '51063',
          city: 'Köln',
          vatId: 'DE123456789',
          iban: 'DE00 1111 1111 1111 1111 11',
        },
        files: { logo: null, stationery_first: null, stationery_following: null },
        buyer: {
          name: 'Familie Hartmann-Lindner',
          address: { lines: ['Ahornweg 14'], postalCode: '51069', city: 'Köln', countryCode: 'DE' },
        },
      },
      p_expected_number: invoiceFixtureField(series, 'nextInvoiceNumber'),
      p_expected_issue_date: today,
    })
    .throwOnError();
  // No screen of the company opens the filed document.
  const documentId = randomUUID();
  await admin
    .rpc('register_invoice_original', {
      ...author(seed),
      p_invoice_id: invoiceId,
      p_document_id: documentId,
      p_storage_path: `${organizationId}/${documentId}/Rechnung.pdf`,
      p_file_name: `Rechnung ${invoiceFixtureField(issued, 'invoiceNumber')}.pdf`,
      p_size_bytes: 4096,
      p_content_hash: 'a'.repeat(64),
    })
    .throwOnError();
  seed.records.add('invoice', key, invoiceId);
  if (key === 'storniert') {
    const { data: next } = await admin
      .rpc('get_invoice_settings', { p_organization_id: organizationId })
      .throwOnError();
    const { data: cancelled } = await admin
      .rpc('cancel_invoice', {
        ...author(seed),
        p_invoice_id: invoiceId,
        p_attempt_key: randomUUID(),
        p_reason: 'Montagezeit falsch angesetzt',
        p_correct: true,
        p_expected_number: invoiceFixtureField(next, 'nextInvoiceNumber'),
        p_expected_issue_date: today,
      })
      .throwOnError();
    seed.records.add('invoice', 'korrektur', invoiceFixtureField(cancelled, 'correctionId'));
  }
  if (key === 'gestellt')
    await admin
      .rpc('record_manual_delivery', {
        ...author(seed),
        p_subject_kind: 'invoice',
        p_subject_id: invoiceId,
        p_document_id: documentId,
        p_note: 'Per Post an Familie Hartmann-Lindner.',
        p_attempt_key: randomUUID(),
      })
      .throwOnError();
}

/** One part returned in full, the replacement part on a draft for the property manager. */
async function seedFixedPriceSteps(seed: CompanySeed): Promise<void> {
  const { admin, records } = seed;
  const jobId = records.id('job', 'pumpe');
  const actor = author(seed);
  await admin
    .rpc('set_work_billing_parties', {
      ...actor,
      p_kind: 'job',
      p_work_id: jobId,
      p_client_id: records.id('customer', 'weg'),
      p_recipient_client_id: records.id('customer', 'sonnenhang'),
      p_expected_version: 1,
    })
    .throwOnError();
  const name = 'Umwälzpumpe mit Dämmschale einbauen';
  const { data: basis } = await admin
    .rpc('record_work_charging_basis', {
      ...actor,
      p_work_kind: 'job',
      p_work_id: jobId,
      p_expected_version: 0,
      p_attempt_key: randomUUID(),
      p_kind: 'festpreis',
      p_fixed_price_cents: 65000,
      p_fixed_price_text: name,
      p_ordered_by_name: 'Thorsten Kessler',
      p_ordered_on: day(seed, -7),
      p_order_channel: 'telefon',
      p_note: 'Abrechnung in zwei Teilen vereinbart.',
    })
    .throwOnError();
  const savePart = async (expected: number, price: number, corrects: string | null) => {
    const { data: step } = await admin
      .rpc(
        'save_billing_step',
        rpcArgs('save_billing_step', {
          ...actor,
          p_kind: 'job',
          p_work_id: jobId,
          p_expected_steps: expected,
          p_attempt_key: randomUUID(),
          p_corrects_step_id: corrects,
          p_positions: [
            {
              sourceKind: 'festpreis',
              sourceId: invoiceFixtureField(basis, 'basisId'),
              quantity: corrects ? '-1' : '1',
              decision: 'billable',
              unitPriceCents: price,
              priceQuantity: 1,
              taxRateBasisPoints: 1900,
              amountCents: corrects ? -price : price,
              unitLabel: 'psch',
              basisVersion: 1,
            },
          ],
        }),
      )
      .throwOnError();
    return invoiceFixtureField(step, 'stepId');
  };
  const first = await savePart(0, 35000, null);
  await savePart(1, 35000, first);
  const stepId = await savePart(2, 30000, null);
  const { data: position } = await admin
    .from('billing_step_positions')
    .select('id,name,unit_price_cents')
    .eq('step_id', stepId)
    .single()
    .throwOnError();
  const lines = [
    {
      ...line(position.name, '1', 'flat_rate', position.unit_price_cents),
      source: { kind: 'billing_position', id: position.id },
    },
  ];
  const amounts = draftAmounts(lines);
  const { data: id } = await admin
    .rpc('create_invoice_from_billing_step', {
      ...actor,
      p_step_id: stepId,
      p_expected_steps: 3,
      p_kind: 'abschlagsrechnung',
      p_attempt_key: randomUUID(),
      p_lines: storedDraftLines(lines, amounts),
      p_totals: amounts.totals,
    })
    .throwOnError();
  records.add('invoice', 'abschlag', id);
}
