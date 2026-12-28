import type { TestWorld } from '../../golden/support/world';
import { invoiceDeliverySeed } from './invoice-delivery-fixtures';
import { layoutNames } from './layout-fixtures';

/**
 * The seed of an issued invoice for `surfaceFixture`. Every invoice loads as an issued record, so that is the
 * page its loading view is held to; a draft is a form. Only those checks import it, so a change here selects
 * no other group.
 */
export const issuedInvoiceSeed = (world: TestWorld) =>
  invoiceDeliverySeed(world, 'delivered', layoutNames(world).client);
