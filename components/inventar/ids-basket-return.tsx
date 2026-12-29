import { StatusPill } from '@/components/ui/badge';
import type { IdsBasketDetail } from '@/lib/ids/basket-schemas';

type BasketReturn = Pick<IdsBasketDetail, 'returnKind' | 'returnFlagMissing'>;

const RETURNS = {
  bestellt: { label: 'Im Shop bestellt', note: 'Der Shop hat die Bestellung schon' },
  warenkorb: { label: 'Nur Warenkorb', note: 'Noch nicht bestellt' },
  unklar: { label: 'Bestellung unklar', note: 'Shop hat nicht gesagt, ob bestellt wurde' },
};

/** A basket without the shop's flag is stored as a plain one, so the missing flag decides first. */
function basketReturn({ returnKind, returnFlagMissing }: BasketReturn): keyof typeof RETURNS {
  return returnFlagMissing ? 'unklar' : returnKind;
}

/** What the shop said about ordering, as the waiting list and the basket's own page show it. */
export function BasketReturnPill({ basket }: { basket: BasketReturn }) {
  const state = basketReturn(basket);
  return (
    <StatusPill domain="shopBasket" state={state}>
      {RETURNS[state].label}
    </StatusPill>
  );
}

/** The sentence under the pill. Every basket has one, so its loading page keeps the line free. */
export function basketReturnNote(basket: BasketReturn): string {
  return RETURNS[basketReturn(basket)].note;
}
