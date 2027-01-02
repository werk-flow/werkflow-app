import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import { MAINTENANCE_SCOPE_OUTCOMES } from './types';

const writeBase = { jobId: uuidSchema, idempotencyKey: uuidSchema };
const reason = z.string().trim().min(3).max(1000);
export const billingDecisionSchema = z.discriminatedUnion('kind', [
  z.object({
    ...writeBase,
    kind: z.literal('in_sykasoft_abgerechnet'),
    invoiceNumber: z.string().trim().max(60),
    billingDay: z.string().date(),
  }),
  z.object({ ...writeBase, kind: z.literal('nicht_abzurechnen'), reason }),
]);
export const billingReversalSchema = z.object({ ...writeBase, decisionId: uuidSchema, reason });
export const billingQuerySchema = z.object({
  organizationId: uuidSchema,
  search: z.string().trim().max(250),
  settled: z.boolean(),
  includeRows: z.boolean().default(true),
  page: z.number().int().min(1).max(1_000_000),
});
const billingRowSchema = z.object({
  job_id: uuidSchema,
  job_number: z.string().nullable(),
  client_name: z.string().nullable(),
  site_name: z.string(),
  visit_day: z.string().date(),
  plans: z.string().nullable(),
  equipment: z.string().nullable(),
  outcomes: z.array(z.enum(MAINTENANCE_SCOPE_OUTCOMES)),
  has_report: z.boolean(),
  settled: z.boolean(),
  decision_id: uuidSchema.nullable(),
  decision_kind: z.enum(['in_sykasoft_abgerechnet', 'nicht_abzurechnen']).nullable(),
  sykasoft_number: z.string().nullable(),
  billing_day: z.string().nullable(),
  reason: z.string().nullable(),
  decided_at: z.string().nullable(),
  actor_name: z.string().nullable(),
  actor_id: uuidSchema.nullable(),
  werkflow_invoice_number: z.string().nullable(),
});
export const billingPageSchema = z.object({
  total: z.number().int().nonnegative(),
  openCount: z.number().int().nonnegative(),
  rows: z.array(billingRowSchema).max(50),
});
export type MaintenanceBillingRow = z.infer<typeof billingRowSchema>;
export type MaintenanceBillingPage = z.infer<typeof billingPageSchema>;

/** Definitive refusals discard the held maintenance and billing details; a transport failure does not. */
export function isMaintenanceAccessRefusal(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'status' in error)
    return error.status === 401 || error.status === 403;
  return (
    typeof error === 'string' &&
    [
      'not_authorized',
      'not_authenticated',
      'not_a_member',
      'no_active_org',
      'organization_changed',
      'maintenance_not_authorized',
    ].includes(error)
  );
}
