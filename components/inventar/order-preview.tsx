'use client';

import type { ReactElement } from 'react';

import { ListPreview } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { TextLink } from '@/components/ui/text-link';
import type { PurchaseOrderListRow } from '@/lib/inventory/order-schemas';
import { ORDER_TARGET_WORDS } from '@/lib/inventory/order-target';
import { formatGermanDate } from '@/lib/utils';
import { WholeNumbers } from './inventory-parts';
import { positionCount, PurchaseOrderStateBadge } from './order-state-badge';

export const orderHref = (id: string): string => `/inventar/bestellungen/${id}`;

/** An order beside its list. Its lines and the receipt of its goods stay on its own page. */
export function OrderPreview({
  order,
  onClose,
}: {
  order: PurchaseOrderListRow;
  onClose: () => void;
}): ReactElement {
  const facts = [
    [ORDER_TARGET_WORDS[order.target.kind], <OrderTargetLink key="target" order={order} />],
    ['Kommission', order.kommission],
    ['Umfang', positionCount(order.lineCount)],
  ] as const;
  return (
    <ListPreview
      {...(order.supplierOrderNumber && { number: order.supplierOrderNumber })}
      href={orderHref(order.id)}
      onClose={onClose}
      title={`Bestellung bei ${order.supplierName}`}
      meta={
        <>
          <PurchaseOrderStateBadge state={order.state} />
          Angelegt am {formatGermanDate(order.createdAt)}
        </>
      }
    >
      <div className="text-sm wrap-anywhere">
        {facts.map(
          ([title, content]) =>
            content && (
              <div key={title} className="mb-4.5">
                <Section density="fact" title={title} state={{ kind: 'ready', content }} />
              </div>
            ),
        )}
      </div>
    </ListPreview>
  );
}

function OrderTargetLink({ order }: { order: PurchaseOrderListRow }): ReactElement {
  return (
    // Opening the preview reads nothing, so the target loads only when somebody goes there.
    <TextLink href={order.target.href} prefetch={false}>
      <WholeNumbers text={order.target.label} />
    </TextLink>
  );
}
