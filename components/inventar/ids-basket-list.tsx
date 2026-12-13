'use client';

import { ShoppingBasket } from 'lucide-react';

import { IDS_BASKET_RETURN_CLASSES } from '@/components/auftraege/status-classes';
import { Badge } from '@/components/ui/badge';
import { ListRow } from '@/components/ui/list-row';
import { TextLink } from '@/components/ui/text-link';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import type { IdsWaitingBasketLink, IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import { formatBerlinDateTime } from '@/lib/utils';

// Received IDS baskets waiting for the office (werk-flow/werkflow-planning#944):
// „Empfangene Warenkörbe“ above the orders, shown only while one waits, and the
// waiting line in an Auftrag's material section. Employees never receive them.

const TARGET_PREFIX = { job: 'Auftrag', project: 'Projekt', location: 'Lager' } as const;

const basketHref = (id: string) => `/inventar/warenkoerbe/${id}`;

/** „Empfangene Warenkörbe“: nothing while none waits; a failed read with its retry. */
export function IdsWaitingBasketList({ baskets }: { baskets: IdsWaitingBaskets }) {
  if (baskets.status === 'failed')
    return (
      <RegionLoadError title="Empfangene Warenkörbe nicht geladen">
        Die empfangenen Warenkörbe konnten nicht geladen werden. Versuche es noch einmal.
      </RegionLoadError>
    );
  if (baskets.baskets.length === 0) return null;
  return (
    <section className="space-y-2" aria-labelledby="ids-waiting-baskets">
      <SectionTitle as="h2" id="ids-waiting-baskets" icon={<ShoppingBasket className="size-4" />}>
        Empfangene Warenkörbe
      </SectionTitle>
      <ul className="space-y-2" aria-label="Empfangene Warenkörbe">
        {baskets.baskets.map((basket) => (
          <ListRow asChild key={basket.id} className="items-start">
            <li>
              <div className="min-w-0 flex-1 space-y-1 wrap-anywhere">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-sm font-medium wrap-anywhere">
                    <TextLink href={basketHref(basket.id)}>Warenkorb von {basket.supplierName}</TextLink>
                  </p>
                  <Badge variant="secondary" className={IDS_BASKET_RETURN_CLASSES[basket.returnKind]}>
                    {basket.returnKind === 'bestellt' ? 'Im Shop bestellt' : 'Nur Warenkorb'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground wrap-anywhere">
                  {TARGET_PREFIX[basket.target.kind]} {basket.target.label}
                </p>
                <p className="text-xs text-muted-foreground">
                  {basket.lineCount === 1 ? '1 Position' : `${basket.lineCount} Positionen`} · empfangen{' '}
                  {formatBerlinDateTime(basket.receivedAt)}
                </p>
              </div>
            </li>
          </ListRow>
        ))}
      </ul>
    </section>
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
