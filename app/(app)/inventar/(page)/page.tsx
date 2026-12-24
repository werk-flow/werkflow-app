import { redirect } from 'next/navigation';

import {
  EmployeeInventoryContent,
  EmployeeInventoryFrame,
} from '@/components/inventar/employee-inventory-content';
import { OFFICE_INVENTORY } from '@/components/inventar/inventory-parts';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readEmployeeInventoryStock } from '@/lib/inventory/employee-stock-read';

import { InventoryContent } from '@/components/inventar/inventory-content';
import { getInventoryMovementHistory, getInventoryOverview } from '@/lib/inventory/catalog-actions';
import { inventoryPageQuerySchema } from '@/lib/inventory/list-page';
import { readWaitingIdsBaskets } from '@/lib/ids/basket-reads';
import { readPurchaseOrderPage } from '@/lib/inventory/order-reads';
import type { PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import type { InventoryMovementPage } from '@/lib/inventory/types';

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await resolveActionContext();
  if (!auth.success) {
    if (auth.error === 'not_authenticated' || auth.error === 'no_active_org') redirect('/login');
    throw new Error('Failed to establish inventory access');
  }
  if (!auth.context.isManagerOrAbove) {
    const result = await readEmployeeInventoryStock(
      createSupabaseAdminClient(),
      auth.context.orgId,
      await searchParams,
    );
    return (
      <EmployeeInventoryFrame>
        {result.success ? (
          <EmployeeInventoryContent stock={result.stock} />
        ) : (
          <ListPageContent
            results={{
              kind: 'failed',
              message:
                result.error === 'row_overflow'
                  ? 'Es gibt zu viele aktive Lager. Bitte das Büro, die Lager zu prüfen, und lade die Seite danach neu.'
                  : 'Die Bestände konnten nicht geladen werden.',
            }}
          />
        )}
      </EmployeeInventoryFrame>
    );
  }
  const params = await searchParams;
  // The movement history and the orders are read only for their own tab, beside the overview.
  const query = inventoryPageQuerySchema.parse(params);
  const [result, historyResult, ordersResult, waitingBaskets] = await Promise.all([
    getInventoryOverview(params),
    query.tab === 'movements' ? getInventoryMovementHistory(params) : null,
    query.tab === 'orders' ? readPurchaseOrderPage(query, query.page) : null,
    query.tab === 'orders' ? readWaitingIdsBaskets(auth.context) : null,
  ]);

  if (!result.success) {
    if (
      result.error === 'not_authenticated' ||
      result.error === 'no_active_org' ||
      result.error === 'not_a_member'
    ) {
      redirect('/login');
    }

    if (result.error === 'not_authorized') {
      redirect('/dashboard');
    }

    return (
      <ListPage {...OFFICE_INVENTORY}>
        <ListPageContent results={{ kind: 'failed', message: 'Das Inventar konnte nicht geladen werden.' }} />
      </ListPage>
    );
  }

  // A failed history read, or a Lager that is not the organization's, fails
  // the movements tab alone; the rest of the page stays usable.
  const history: InventoryMovementPage | null = historyResult
    ? historyResult.success
      ? historyResult.history
      : { status: 'failed' }
    : null;

  // A failed read of the orders fails their tab alone.
  const orders: PurchaseOrderPage | null = ordersResult
    ? ordersResult.success
      ? ordersResult.orders
      : { status: 'failed' }
    : null;

  return (
    <InventoryContent
      overview={result.overview}
      history={history}
      orders={orders}
      waitingBaskets={waitingBaskets}
    />
  );
}
