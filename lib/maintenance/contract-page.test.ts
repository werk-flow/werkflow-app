import { expect, test } from 'bun:test';
import { groupContractPlans } from './contract-page';

test('a customer-wide contract groups plans by Einsatzort without mixing their intervals', () => {
  const plans = [
    { siteId: 'one', siteName: 'Lindenhof 1', intervalMonths: 6 },
    { siteId: 'two', siteName: 'Lindenhof 2', intervalMonths: 12 },
    { siteId: 'one', siteName: 'Lindenhof 1', intervalMonths: 12 },
  ] as const;
  expect(groupContractPlans(plans)).toEqual([
    { siteId: 'one', siteName: 'Lindenhof 1', plans: [plans[0], plans[2]] },
    { siteId: 'two', siteName: 'Lindenhof 2', plans: [plans[1]] },
  ]);
});
