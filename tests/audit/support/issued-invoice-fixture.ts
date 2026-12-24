import type { TestWorld } from '../../golden/support/world';
import { invoiceDeliverySeed, parseDeliverySeed } from './invoice-delivery-fixtures';
import { layoutNames } from './layout-fixtures';
import { surfaceFixture } from './surface-fixtures';

/**
 * The page of an issued invoice. Every invoice loads as an issued record, so that is the page its loading
 * view is held to; a draft is a form. Only those checks import it, so a change here selects no other group.
 */
export async function issuedInvoiceRoute(world: TestWorld): Promise<string> {
  const seed = invoiceDeliverySeed(world, 'delivered', layoutNames(world).client);
  const { id } = parseDeliverySeed(await surfaceFixture(world, seed.name, seed.create));
  return `/rechnungen/${id}`;
}
