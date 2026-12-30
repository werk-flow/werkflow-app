import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { centsToEuroInput } from '@/lib/price-catalog/money';
import { buildInvoiceRevision } from './typed-values';

test('a gross amount keeps every cent and net is within half a cent of its exact share', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
      fc.constantFrom('19', '7'),
      (cents, rate) => {
        const result = buildInvoiceRevision(null, {
          invoiceNumber: 'E',
          issueDate: '2026-03-10',
          supplier: { name: 'Nord' },
          amounts: { gross: centsToEuroInput(cents), rate: rate === '19' ? '19' : '7' },
        });
        if (!result.ok) throw new Error('valid gross refused');
        const { net_cents: net, tax_cents: tax } = result.values;
        if (net === null || tax === null) throw new Error('missing amount');
        expect(net + tax).toBe(cents);
        const divisor = BigInt(100 + Number(rate));
        const delta = BigInt(net) * divisor - BigInt(cents) * BigInt(100);
        expect(delta * BigInt(2) > -divisor && delta * BigInt(2) <= divisor).toBe(true);
      },
    ),
  );
});
