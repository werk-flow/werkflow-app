import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { roundHalfAwayFromZero } from '@/lib/testing/invoice-arbitraries';
import { stageOmdProduct } from './staged-line';

test('OMD rounds exact thousandths to cents once, half away from zero, or refuses storage overflow', () => {
  fc.assert(
    fc.property(fc.bigInt({ min: BigInt(0), max: BigInt('999999999999') }), (thousandths) => {
      const value = `${String(thousandths / BigInt(1000)).padStart(15, '0')}.${String(thousandths % BigInt(1000)).padStart(3, '0')}`;
      const expected = roundHalfAwayFromZero(thousandths, BigInt(10));
      const result = stageOmdProduct({
        supplierPid: 'N-15',
        basic: { productShortDescr: 'Kupferrohr', priceOnDemand: false },
        prices: { netPrice: { value, currency: 'EUR', basis: 100, quantityUnit: 'MTR' } },
      });
      if (expected > BigInt(2_147_483_647))
        expect(result).toEqual({ success: false, error: 'invalid_amount' });
      else {
        expect(result.success).toBe(true);
        if (result.success) expect(result.line.price_cents).toBe(Number(expected));
      }
    }),
  );
});
