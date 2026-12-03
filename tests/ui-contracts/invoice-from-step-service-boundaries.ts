// Isolated stand-in for `@/lib/invoices/billing-step-actions`: each saved step
// of the billing review offers „Rechnung erstellen“. No contract creates an
// invoice from a step.
import { unexpectedWrite } from './held-write-boundary';

export const createInvoiceDraftFromStep = unexpectedWrite;
