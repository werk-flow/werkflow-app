import { RecordRow } from '@/components/shared/record-rows';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { formatBerlin, formatBerlinTime, formatGermanDate } from '@/lib/utils';

const events = {
  registered: 'Hochgeladen',
  reviewed: 'Werte eingetragen',
  approved: 'Freigegeben',
  disputed: 'Als strittig markiert',
  rejected: 'Abgelehnt',
  reopened: 'Wieder geöffnet',
};
export function InvoiceHistory({ history }: { history: InvoiceRecord['history'] }) {
  return (
    <div className="divide-y">
      {history.toReversed().map((event) => {
        const { changed, actor_name: actor, event_type: type, created_at: at } = event;
        const assignment = type === 'reviewed' && changed?.supplier_id && Object.keys(changed).length === 1;
        const day = type === 'reviewed' && changed?.skonto_until;
        const title = assignment
          ? event.supplier_proposed
            ? 'Lieferant vorgeschlagen'
            : 'Lieferant zugeordnet'
          : day
            ? 'Skonto bis ' + formatGermanDate(day) + ' eingetragen'
            : events[type];
        return (
          <RecordRow
            key={event.version}
            kind="history"
            dateTime={at}
            date={formatBerlin(at, 'date')}
            time={formatBerlinTime(at)}
          >
            {title}
            {actor && (assignment && event.supplier_proposed ? ' nach Zuordnung durch ' : ' von ') + actor}
            {type === 'registered' &&
              event.value_source === 'structured' &&
              ', Werte aus der E-Rechnung gelesen'}
            {event.reason && ': ' + event.reason}
          </RecordRow>
        );
      })}
    </div>
  );
}
