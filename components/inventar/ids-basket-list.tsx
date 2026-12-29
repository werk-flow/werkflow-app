'use client';

import { ShoppingBasket } from 'lucide-react';

import { ListResultRow } from '@/components/shared/list-rows';
import { BasketReturnPill } from './ids-basket-return';
import { InventoryReadRegion } from './inventory-read';
import { OrderTarget, positionCount } from './order-state-badge';
import { TextLink } from '@/components/ui/text-link';
import { Section } from '@/components/shared/section';
import type { IdsWaitingBasketLink, IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import { formatBerlinDateTime } from '@/lib/utils';

// Received IDS baskets waiting for the office (werk-flow/werkflow-planning#944):
// „Empfangene Warenkörbe“ above the orders, shown only while one waits, and the
// waiting line in an Auftrag's material section. Employees never receive them.

const basketHref = (id: string) => `/inventar/warenkoerbe/${id}`;

/** „Empfangene Warenkörbe“: nothing while none waits; a failed read with its retry. */
export function IdsWaitingBasketList({
  baskets,
  stale,
}: {
  baskets: IdsWaitingBaskets | null;
  stale: boolean;
}) {
  // Hidden while empty: only companies with a shop connection receive baskets.
  if (!baskets || (baskets.status === 'loaded' && !baskets.baskets.length)) return null;
  const section = (
    <Section
      title="Empfangene Warenkörbe"
      icon={ShoppingBasket}
      note="Die Filter gelten nur für Bestellungen."
      state={
        baskets.status === 'failed'
          ? { kind: 'failed', message: 'Die empfangenen Warenkörbe konnten nicht geladen werden' }
          : {
              kind: 'ready',
              content: <BasketRows baskets={baskets.baskets} />,
            }
      }
    />
  );
  return stale ? (
    <InventoryReadRegion
      stale
      notice="Die empfangenen Warenkörbe konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell."
    >
      {section}
    </InventoryReadRegion>
  ) : (
    section
  );
}

function BasketRows({ baskets }: { baskets: Extract<IdsWaitingBaskets, { status: 'loaded' }>['baskets'] }) {
  return (
    <ul className="divide-y border-y" aria-label="Empfangene Warenkörbe">
      {baskets.map((basket) => (
        <li key={basket.id}>
          <ListResultRow
            title={<TextLink href={basketHref(basket.id)}>Warenkorb von {basket.supplierName}</TextLink>}
            status={<BasketReturnPill basket={basket} />}
            meta={
              <div className="min-w-0 space-y-0.5 wrap-anywhere">
                <p>
                  <OrderTarget target={basket.target} />
                </p>
                <p>
                  {positionCount(basket.lineCount)} · empfangen {formatBerlinDateTime(basket.receivedAt)}
                </p>
              </div>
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
