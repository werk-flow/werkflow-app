import { ListChecks, Trash2 } from 'lucide-react';

import { TAKE_OVER_DETAIL, TAKE_OVER_TITLE } from '@/components/inventar/ids-basket-step';
import { LoadingField } from '@/components/loading-states/loading-field';
import { FormPair } from '@/components/shared/form-pair';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { PURCHASE_ORDERS_CRUMB } from '@/lib/inventory/orders-crumb';

const LOADING_POSITIONS = [1, 2];

/** What the shop sent for each line, and the fields that decide about it. */
function BasketLinesSkeleton() {
  return (
    <div className="divide-y" inert>
      {LOADING_POSITIONS.map((position) => (
        <RecordRow key={position} kind="line" loading title="" details={['Art.-Nr.', 'Preis']}>
          <FormPair>
            <LoadingField label={`Übernahme von Position ${position}`} />
            <LoadingField label={`Artikel für Position ${position}`} />
          </FormPair>
        </RecordRow>
      ))}
    </div>
  );
}

/** A basket while it loads, as a received one stands that waits for the office. */
export function IdsBasketPageSkeleton() {
  return (
    <RecordPageFrame
      variant="standard"
      back={PURCHASE_ORDERS_CRUMB}
      number="Warenkorb"
      state={{
        kind: 'loading',
        badges: true,
        customer: true,
        utility: true,
        next: {
          action: { label: 'Bestellung übernehmen', icon: ListChecks },
          title: TAKE_OVER_TITLE,
          detail: TAKE_OVER_DETAIL,
          secondary: [{ label: 'Verwerfen', icon: Trash2 }],
          docked: true,
        },
        main: [
          {
            id: 'positionen',
            title: 'Positionen',
            count: null,
            state: { kind: 'loading', skeleton: <BasketLinesSkeleton /> },
          },
        ],
        facts: [
          { id: 'grosshaendler', title: 'Großhändler', state: { kind: 'loading' } },
          // A basket goes to a job, a project or a Lager, so a bar stands for the word too.
          { id: 'ziel', region: <Section density="fact" title="Lager" state={{ kind: 'loading' }} /> },
          { id: 'bestellnummer', title: 'Bestellnummer', state: { kind: 'loading' } },
          { id: 'kommission', title: 'Kommission', state: { kind: 'loading' } },
          { id: 'empfangen', title: 'Empfangen', state: { kind: 'loading' } },
        ],
      }}
    />
  );
}
