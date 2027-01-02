import type { ReactNode } from 'react';
import { ListResultRow } from '@/components/shared/list-rows';

type Props =
  | { loading: true }
  | { loading?: false; title: ReactNode; amount: ReactNode; menu: ReactNode; meta: ReactNode };

/** Trim list padding to record spacing. The amount and the menu slot stay beside the first line, even after reversal. */
export function PaymentRow(props: Props) {
  return (
    <li className="relative flow-root">
      <div className="-my-1.5">
        <ListResultRow
          loading={props.loading ?? false}
          title={props.loading ? '' : props.title}
          status={
            props.loading ? (
              <span className="size-4" />
            ) : (
              props.amount && <span className="self-start whitespace-nowrap">{props.amount}</span>
            )
          }
          actions={!props.loading && <div className="absolute top-0 flex h-9 items-center">{props.menu}</div>}
          meta={props.loading ? 'Datum' : props.meta}
        />
      </div>
    </li>
  );
}
