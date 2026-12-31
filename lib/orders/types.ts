import type { AcceptedScopeSection, ScopeTotals } from '@/lib/offers/accepted-scope';
import type { WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { ChargingPricing } from './charging-basis';
import type { ExtraDecision, ExtraPriceStatus } from './extra-types';

// An order: an accepted offer converted into work once, with the Annahme's
// Auftragsumfang as its baseline
// (supabase/migrations/20270701160000_convert_an_accepted_offer_into_work_once.sql).

/** What a conversion creates: a new job, a new project, or the job or project the offer was written for. */
const ORDER_TARGETS = ['job', 'project', 'offer_work'] as const;
export type OrderTarget = (typeof ORDER_TARGETS)[number];

export const convertOfferSchema = z.object({
  offerId: uuidSchema,
  /** The version the dialog opened on: a change another session made meanwhile refuses the conversion. */
  expectedVersion: z.number().int().positive(),
  /** One key per pressed conversion: a retried press answers with the first work. */
  attemptKey: uuidSchema,
  target: z.enum(ORDER_TARGETS),
  /** The new work's title; the offer's own work keeps its title. */
  title: z.string().trim().max(200),
});
export type ConvertOfferInput = z.input<typeof convertOfferSchema>;

/** The work an offer became, with what its detail route needs. */
export type OfferWork = {
  kind: 'job' | 'project';
  id: string;
  number: string;
  title: string;
  /** For a job of a project, the project's number. */
  projectNumber: string | null;
};

/** The Nachtrag a Nachtragsangebot prices, with the order it changes and the work they belong to. */
export type OfferExtra = {
  extraId: string;
  /** The title of the Nachweis revision it priced. */
  title: string;
  /** Whether that is the revision the Nachtrag reports now; an earlier one's offer is neither sent nor accepted. */
  current: boolean;
  /** The number of the offer the order was converted from; null on a Festpreis Abrechnungsgrundlage. */
  orderOfferNumber: string | null;
  work: OfferWork;
};

/**
 * Why an offer is neither sent nor accepted because of its Nachtrag: `outdated` when the Nachtrag reports a later
 * revision than the offer priced, `unknown` while its read failed. Null for a current one and for any other offer.
 */
export type OfferExtraBlock = 'outdated' | 'unknown' | null;

export function offerExtraBlock(extra: OfferExtra | null | 'failed'): OfferExtraBlock {
  if (extra === 'failed') return 'unknown';
  return extra && !extra.current ? 'outdated' : null;
}

/** An order as Admin and Büro read it on its work: the offer, the Annahme and the Auftragsumfang with its prices. */
export type WorkOrder = {
  id: string;
  /** The job or project the order is bound to, whose billing review it opens. */
  work: WorkLeadTarget;
  offerId: string;
  offerNumber: string;
  revision: number;
  acceptedByName: string;
  acceptedOn: string;
  convertedAt: string;
  /** Null once the person's account is deleted. */
  convertedBy: string | null;
  scope: AcceptedScopeSection[];
  totals: ScopeTotals;
  /** The order's changes, oldest first. */
  changes: OrderChange[];
  /** The order's changes agreed „nach Aufwand“, oldest first; none counts in a total. */
  rateChanges: OrderRateChange[];
  /** The Auftragsumfang with every released change, VAT per rate over all their lines; null while none is released. */
  totalsWithChanges: ScopeTotals | null;
};

/**
 * A change to an order: an accepted Nachtragsangebot with its Auftragsumfang
 * and prices as its Annahme froze them, and where its Nachtrag stands.
 */
export type OrderChange = {
  acceptanceId: string;
  offerId: string;
  offerNumber: string;
  revision: number;
  acceptedByName: string;
  acceptedOn: string;
  /** The title of the Nachweis revision the Nachtragsangebot priced. */
  extraTitle: string;
  decision: ExtraDecision;
  priceStatus: ExtraPriceStatus;
  scope: AcceptedScopeSection[];
  totals: ScopeTotals;
};

/**
 * A change to an order agreed „nach Aufwand“: the rates its Nachtrag froze
 * for the order's Auftraggeber on the day the office recorded it, and where
 * its Nachtrag stands.
 */
export type OrderRateChange = {
  agreementId: string;
  /** The day whose prices were frozen. */
  priceDay: string;
  agreedAt: string;
  /** Null once the person's account is deleted. */
  agreedBy: string | null;
  pricing: ChargingPricing;
  /** The title of the Nachweis revision the agreement covers. */
  extraTitle: string;
  decision: ExtraDecision;
  priceStatus: ExtraPriceStatus;
};

/** A line of the scope the field and the project lead read: text, quantity and unit. */
export type FieldScopeLine =
  | { kind: 'text'; name: string; description: string }
  | {
      kind: 'position';
      number: string;
      name: string;
      description: string;
      quantity: string;
      unitLabel: string;
    };

type FieldScopeSection = { number: string; title: string; lines: FieldScopeLine[] };

/**
 * One order's scope for the field and the project lead. The type holds no
 * price, cost, discount or total, and lib/orders/field-scope.test.ts keeps it so.
 */
export type FieldScopeOrder = {
  offerNumber: string;
  /** `project`: the order of the job's project, shown beside the job's own. */
  workKind: 'job' | 'project';
  /** A released change of the order before it, from its Nachtragsangebot or agreed „nach Aufwand“. */
  change: boolean;
  /** A change agreed „nach Aufwand“: the Nachweis's title and what was done, and the order's offer number. */
  timeAndMaterial: boolean;
  sections: FieldScopeSection[];
};

/**
 * The ids of the orders of a job and of its project, and of the job's
 * Nachträge and Abrechnungsgrundlage versions, embedded in the job's own read,
 * so a page reads an order or a charging basis only for work that has one.
 */
export const JOB_ORDERS_EMBED =
  'job_orders:orders!orders_job_fk(id), job_project:projects!jobs_project_id_fkey(project_orders:orders!orders_project_fk(id)), job_extras:order_extras!order_extras_job_fk(id), job_charging_bases:work_charging_bases!work_charging_bases_job_fk(id)';

/**
 * Which of a job's work holds an order: the job itself, its project, or both;
 * and whether the job holds Nachträge, which stay when it leaves an ordered project.
 */
export type JobOrderPresence = { job: boolean; project: boolean; extras: boolean };
