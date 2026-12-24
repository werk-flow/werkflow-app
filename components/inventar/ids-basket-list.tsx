'use client';

import { ShoppingBasket } from 'lucide-react';

import { ListResultFrame } from '@/components/shared/list-result-frame';
import { Section } from '@/components/shared/section';
import { StatusPill } from '@/components/ui/badge';
import { TextLink } from '@/components/ui/text-link';
import type { IdsWaitingBasketLink, IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import { formatBerlinDateTime } from '@/lib/utils';
import { FactLine } from './inventory-parts';
import { positionCount, PurchaseOrderTarget } from './order-state-badge';

// Received IDS baskets waiting for the office (werk-flow/werkflow-planning#944):
// „Empfangene Warenkörbe“ above the orders, shown only while one waits, and the
// waiting line in an Auftrag's material section. Employees never receive them.

const basketHref = (id: string) => `/inventar/warenkoerbe/${id}`;

/** „Empfangene Warenkörbe“; a failed read with its retry. Omit it while no basket waits. */
export function IdsWaitingBasketList({ baskets }: { baskets: IdsWaitingBaskets }) {
  return (
    <Section
      title="Empfangene Warenkörbe"
      icon={ShoppingBasket}
      state={
        baskets.status === 'failed'
          ? { kind: 'failed', message: 'Die empfangenen Warenkörbe konnten nicht geladen werden' }
          : { kind: 'ready', content: <BasketRows baskets={baskets.baskets} /> }
      }
    />
  );
}

function BasketRows({ baskets }: { baskets: Extract<IdsWaitingBaskets, { status: 'loaded' }>['baskets'] }) {
  return (
    <ul className="divide-y border-y">
      {baskets.map((basket) => (
        <li key={basket.id}>
          <ListResultFrame
            link={{ href: basketHref(basket.id) }}
            title={
              <span className="min-w-0 flex-1 font-semibold wrap-anywhere md:text-sm">
                Warenkorb von {basket.supplierName}
              </span>
            }
            status={
              <StatusPill domain="shopBasket" state={basket.returnKind}>
                {basket.returnKind === 'bestellt' ? 'Im Shop bestellt' : 'Nur Warenkorb'}
              </StatusPill>
            }
            meta={
              <>
                <FactLine>
                  <PurchaseOrderTarget target={basket.target} />
                </FactLine>
                <FactLine>
                  {positionCount(basket.lineCount)} · empfangen {formatBerlinDateTime(basket.receivedAt)}
                </FactLine>
              </>
            }
          />
        </li>
      ))}
    </ul>
  );
}

/** „Warenkorb von … wartet auf Übernahme“, once per waiting basket of the work. */
export function IdsBasketWaitingLines({ baskets }: { baskets: readonly IdsWaitingBasketLink[] }) {
  return (
    <ul className="mb-4 space-y-1" aria-label="Wartende Warenkörbe">
      {baskets.map((basket) => (
        <li key={basket.id} className="text-sm wrap-anywhere">
          <TextLink href={basketHref(basket.id)}>
            Warenkorb von {basket.supplierName} wartet auf Übernahme
          </TextLink>
        </li>
      ))}
    </ul>
  );
}
