import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { InvoiceEdits } from './typed-values';

const text = z.string();
const amounts = z.union([
  z.strictObject({ rate: z.enum(['19', '7', 'AE']), gross: text }),
  z.strictObject({
    rate: z.literal('multiple'),
    gross: text,
    net19: text,
    tax19: text,
    net7: text,
    tax7: text,
  }),
]);
const edits = z
  .strictObject({
    supplier: z.union([z.strictObject({ id: uuidSchema }), z.strictObject({ name: text })]),
    invoiceNumber: text,
    issueDate: text,
    dueDate: text,
    skontoUntil: text,
    serviceStart: text,
    serviceEnd: text,
    kind: z.enum(['invoice', 'credit_note']),
    orderNumber: text,
    sellerVatId: text,
    prepaid: text,
    amounts,
  })
  .partial()
  .transform(
    (input): InvoiceEdits => Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)),
  );

export const invoiceReviewSchema = z.strictObject({
  invoiceId: uuidSchema,
  organizationId: uuidSchema,
  version: z.number().int().positive(),
  attemptKey: uuidSchema,
  edits,
  duplicateOf: z
    .strictObject({ invoiceIds: z.array(uuidSchema).min(1), reason: text.trim().min(1) })
    .optional(),
});
