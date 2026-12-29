import { formatBerlinDateTimeInput } from '@werkflow/domain/berlin';
import { PHONE_KIND } from '@/lib/ui/forgiving-input';
import type { UpdateClientRequestInput } from './actions';
import type { ClientRequest } from './types';

type EditKey = keyof NonNullable<UpdateClientRequestInput['expected']>;
type EditFields = Pick<ClientRequest, EditKey>;
type EditControls = { [K in EditKey]: NonNullable<EditFields[K]> };

/** Compare the controls as shown, but keep the exact saved values for the database comparison. */
export function editRequestInput(
  opening: EditFields & Pick<ClientRequest, 'clientId' | 'siteId'>,
  fields: EditControls,
  { receivedAtDate, callbackDueAtDate }: { receivedAtDate: Date | null; callbackDueAtDate: Date | null },
): UpdateClientRequestInput | null {
  const changes: Partial<EditFields> = {};
  const expected: Partial<EditFields> = {};
  function change<K extends EditKey>(key: K, value: EditFields[K]) {
    if ((opening[key]?.trim() || null) === value) return;
    changes[key] = value;
    expected[key] = opening[key];
  }

  change('summary', fields.summary.trim());
  for (const key of ['details', 'requestNumber', 'assignedTo'] as const) {
    change(key, fields[key].trim() || null);
  }
  if (!opening.clientId) {
    for (const key of ['callerName', 'callerEmail', 'callerAddress'] as const) {
      change(key, fields[key].trim() || null);
    }
    // Blur alone can reformat the number. Only a different number needs a guard.
    if (
      PHONE_KIND.normalize(fields.callerPhone).value !== PHONE_KIND.normalize(opening.callerPhone ?? '').value
    ) {
      change('callerPhone', fields.callerPhone.trim() || null);
    }
  }
  if (opening.clientId && opening.siteId) change('equipmentId', fields.equipmentId || null);
  change('category', fields.category);
  change('urgency', fields.urgency);
  change('source', fields.source);

  // The Berlin control omits seconds and cannot distinguish the two autumn instants.
  if (receivedAtDate && fields.receivedAt !== formatBerlinDateTimeInput(opening.receivedAt)) {
    change('receivedAt', receivedAtDate.toISOString());
  }
  const callback = opening.callbackDueAt ? formatBerlinDateTimeInput(opening.callbackDueAt) : '';
  if (fields.callbackDueAt !== callback) change('callbackDueAt', callbackDueAtDate?.toISOString() ?? null);
  return Object.keys(changes).length ? { ...changes, expected } : null;
}
