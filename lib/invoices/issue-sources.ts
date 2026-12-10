import 'server-only';

import { readCompanyProfile } from '@/lib/company-profile/reads';
import { getCachedMemberships } from '@/lib/data/cached';
import type { AdminClient } from '@/lib/supabase/admin';
import { draftAmounts } from './amounts';
import { allowancePercentOf, skontoBasisPointsOf } from './prepayment-skonto';
import { postalAddressOf, type IssueFinding, type IssueSnapshot } from './issue-model';
import { billsWorkChain, INVOICE_KIND_LABELS, MAX_DEDUCTED_INSTALMENTS, type InvoiceDetail } from './types';

/** What keeps a Schlussrechnung from its number besides the fields: too many instalments, or more deducted than billed. */
function finalFindings(invoice: InvoiceDetail): IssueFinding[] {
  if (invoice.kind !== 'schlussrechnung' || invoice.lines.length === 0) return [];
  if (invoice.deductibleCount > MAX_DEDUCTED_INSTALMENTS) {
    return [
      {
        label: `Höchstens ${MAX_DEDUCTED_INSTALMENTS} Anzahlungen und Abschläge je Schlussrechnung (es sind ${invoice.deductibleCount})`,
        href: null,
      },
    ];
  }
  // A tier reached whose amounts could not be computed never issues without them.
  if (skontoBasisPointsOf(invoice.prepaymentSkonto) !== null && invoice.allowances.length === 0) {
    return [{ label: 'Skonto für Anzahlung: Es lässt sich für diese Beträge nicht berechnen', href: null }];
  }
  // Its Stornorechnung would ask the customer to pay, so a negative Schlussrechnung could never be cancelled.
  const skonto = allowancePercentOf(invoice.allowances);
  if (draftAmounts(invoice.lines, invoice.deductions, skonto).totals.grossCents >= 0) return [];
  // Only the Skonto für Anzahlung takes it below zero: the office removes it, the lines are right.
  if (skonto !== null && draftAmounts(invoice.lines, invoice.deductions).totals.grossCents >= 0) {
    return [
      {
        label:
          'Skonto für Anzahlung: Es macht die Schlussrechnung negativ. Entferne es für diese Schlussrechnung',
        href: null,
      },
    ];
  }
  return [
    { label: 'Positionen, die die abgezogenen Anzahlungen und Abschläge mindestens decken', href: null },
  ];
}

// What a draft is issued from: its own lines and terms, one read of the
// company profile, and the Rechnungsempfänger's name and address. The issue
// and the draft's preview build the same invoice from them.

/** What a draft lacks before the rules can read it. */
export function completenessFindings(invoice: InvoiceDetail): IssueFinding[] {
  const serviceLabel =
    invoice.kind === 'anzahlungsrechnung'
      ? 'Voraussichtliches Leistungsdatum oder voraussichtlicher Leistungszeitraum'
      : 'Leistungsdatum oder Leistungszeitraum';
  return [
    // A deleted Auftrag or Projekt leaves its instalment without the work it is part of.
    ...(billsWorkChain(invoice.kind) && !invoice.work
      ? [{ label: `Auftrag oder Projekt der ${INVOICE_KIND_LABELS[invoice.kind]}`, href: null }]
      : []),
    ...(invoice.lines.length === 0 ? [{ label: 'Mindestens eine Position', href: null }] : []),
    ...(invoice.serviceStart ? [] : [{ label: serviceLabel, href: null }]),
    ...finalFindings(invoice),
    ...(postalAddressOf(invoice.recipient.address)
      ? []
      : [
          {
            label: 'Anschrift des Rechnungsempfängers mit Straße, Postleitzahl und Ort',
            href: `/kunden/${invoice.recipient.id}`,
          },
        ]),
  ];
}

/** The snapshot the issue stores: one read of the company profile, and the Rechnungsempfänger. */
export async function readIssueSnapshot(
  admin: AdminClient,
  context: { userId: string; orgId: string; isManagerOrAbove: boolean },
  invoice: InvoiceDetail,
): Promise<IssueSnapshot | null> {
  const address = postalAddressOf(invoice.recipient.address);
  const [stored, memberships] = await Promise.all([
    readCompanyProfile(admin, context),
    getCachedMemberships(context.userId),
  ]);
  const organization = memberships.find((membership) => membership.orgId === context.orgId);
  if (!stored.success || !organization || !address) return null;
  return {
    organizationName: organization.name,
    profile: stored.profile.details,
    files: stored.filePaths,
    buyer: { name: invoice.recipient.name, address },
  };
}
