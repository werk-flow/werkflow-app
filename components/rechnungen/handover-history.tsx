import { RecordRow } from '@/components/shared/record-rows';
import type { HandoverRead } from '@/lib/accounting/handover-read';
import { ACCOUNTING_HANDOVER_LABELS } from '@/lib/accounting/months';
import { formatGermanDate } from '@/lib/utils';

const labels = { ...ACCOUNTING_HANDOVER_LABELS, draft: 'Abgeschlossen', handed_over: 'Übergeben' };
export function HandoverHistory({ events }: Pick<HandoverRead, 'events'>) {
  return (
    <>
      {events.toReversed().map(({ state, actor_name, reason, created_at }) => {
        const by = state === 'draft' || state === 'replaced' ? ' von ' : ', eingetragen von ';
        return (
          <RecordRow key={state} kind="history" date={formatGermanDate(created_at)} dateTime={created_at}>
            {labels[state] + (actor_name ? by + actor_name : '') + (reason ? ': ' + reason : '')}
          </RecordRow>
        );
      })}
    </>
  );
}
