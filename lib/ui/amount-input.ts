import { centsToEuroInput, parseEuroCents } from '@/lib/price-catalog/money';
import { inputKind, type NormalizedInput } from '@/lib/ui/input-kind';

/** Comma or dot, spaces between thousands and a trailing „€“ are fine; the field then reads „1234,50“. */
function normalizeAmount(text: string): NormalizedInput {
  const compact = text.replace(/(\d)\s+(?=\d)/g, '$1');
  // The shape only: each form checks its own bound when it saves.
  const cents = parseEuroCents(compact, Number.MAX_SAFE_INTEGER);
  if (cents === undefined)
    return { value: text.trim(), invalid: 'Gib den Betrag als Zahl ein, etwa 1234,50.' };
  return { value: centsToEuroInput(cents) };
}

/** A euro amount (forgiving-input.ts); its own module, so only amount fields carry the money parser. */
export const AMOUNT_KIND = inputKind({ type: 'text', inputMode: 'decimal' }, normalizeAmount);
