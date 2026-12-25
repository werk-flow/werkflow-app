import { setImmediate } from 'node:timers/promises';

import { checkEn16931, En16931CheckError } from '@/lib/invoicing/check-en16931';
import { logError } from '@/lib/logging';

import { readEmbeddedInvoice } from './embedded-invoice';
import { NotReadable, type InvoiceFinding, type RuleCheck, type SupplierInvoiceValues } from './model';
import { readInvoiceXml, type ReadInvoice } from './read-invoice';

// Reads one received original, from its bytes alone: neither its name nor its
// stored type is trusted. Whatever is wrong with it becomes a finding, so the
// original is always received. No byte of it reaches a log or a model.

/**
 * What the rule engine takes at most. It runs on the server's one thread, so
 * every other request of the instance waits for it. Its time grows with the
 * lines, far faster with the VAT rows, and with every attribute and comment a
 * crafted file adds. The numbers are our measured choice for about two seconds
 * at most, not a rule of EN 16931: a usual invoice of 50 lines took one second.
 * A larger one keeps its values and the sums check, and its answer says that
 * the rules were not checked.
 */
const RULE_CHECK_LIMITS = {
  lines: 50,
  taxRows: 10,
  elements: 2_000,
  attributes: 1_000,
  marks: 5_000,
  characters: 1_000_000,
};

export type ReadOriginal = {
  /** Null when the document gives none, to be typed in. */
  values: SupplierInvoiceValues | null;
  ruleCheck: RuleCheck;
  findings: InvoiceFinding[];
};

/** The XML of the file: itself, or the one a PDF carries; null for anything else. */
function invoiceXmlOf(bytes: Uint8Array): Uint8Array | null {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  // A UTF-8 or UTF-16 byte order mark, then white space, then markup. Its text may mention a PDF header.
  if (/^(?:\u00ef\u00bb\u00bf|\u00ff\u00fe|\u00fe\u00ff)?[\0\s]*</.test(head)) return bytes;
  return head.includes('%PDF-') ? readEmbeddedInvoice(bytes) : null;
}

const isTooLargeForRules = ({ values, document, taxRowCount }: ReadInvoice): boolean =>
  values.lines.length > RULE_CHECK_LIMITS.lines ||
  taxRowCount > RULE_CHECK_LIMITS.taxRows ||
  document.elements > RULE_CHECK_LIMITS.elements ||
  document.attributes > RULE_CHECK_LIMITS.attributes ||
  document.marks > RULE_CHECK_LIMITS.marks ||
  document.text.length > RULE_CHECK_LIMITS.characters;

async function checkRules(
  invoice: ReadInvoice,
): Promise<{ ruleCheck: RuleCheck; findings: InvoiceFinding[] }> {
  if (invoice.syntax === 'ubl') return { ruleCheck: 'not_checked_ubl', findings: [] };
  if (isTooLargeForRules(invoice)) return { ruleCheck: 'not_checked_too_large', findings: [] };
  // Reading a crafted file can take as long as its rules, so other requests get their turn in between.
  // The first wait can end before the event loop looks for them; the second comes after one full pass.
  await setImmediate();
  await setImmediate();
  try {
    const { valid, errors } = await checkEn16931(invoice.document.text);
    // The rule's id and the field are fixed; its text is left out.
    const findings = errors.map(({ ruleId, field }) => ({ kind: 'rule' as const, code: ruleId, field }));
    return { ruleCheck: valid ? 'passed' : 'failed', findings };
  } catch (error) {
    if (!(error instanceof En16931CheckError)) throw error;
    logError('readOriginal: rule check unavailable', error.cause);
    return { ruleCheck: 'unavailable', findings: [] };
  }
}

export async function readOriginal(bytes: Uint8Array): Promise<ReadOriginal> {
  try {
    const xml = invoiceXmlOf(bytes);
    if (!xml) {
      return {
        values: null,
        ruleCheck: 'no_data',
        findings: [{ kind: 'format', code: 'no_structured_data' }],
      };
    }
    const invoice = readInvoiceXml(xml);
    const rules = await checkRules(invoice);
    return {
      values: invoice.values,
      ruleCheck: rules.ruleCheck,
      findings: [...rules.findings, ...invoice.findings],
    };
  } catch (error) {
    if (!(error instanceof NotReadable)) throw error;
    return { values: null, ruleCheck: 'no_data', findings: [error.finding] };
  }
}
