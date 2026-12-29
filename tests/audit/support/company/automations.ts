import { randomUUID } from 'node:crypto';
import { LIST_PAGE_SIZE } from '../../../../lib/ui/list-pagination';
import { releaseAutomations } from '../../../golden/support/db/photo-cases';
import { berlinInstant, day, type CompanySeed } from './records';

/** A page and one more in „Bereit“. Older, closed requests leave the office's current work in place. */
export async function seedAutomations(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId } = seed;
  await releaseAutomations(organizationId);
  const ready = Array.from({ length: LIST_PAGE_SIZE + 1 }, (_, index) => ({
    id: randomUUID(),
    organization_id: organizationId,
    created_by: officeId,
    caller_name:
      ['Familie Musterbach', 'Café Beispielblüte', 'Hausverwaltung Wolkenhain'][index] ??
      `Musterhof, Haus ${index + 1}`,
    summary: 'Heizung im Musterhaus',
    details: 'Im Dachgeschoss bleibt der Heizkörper kalt.',
    request_number: `ANF-${seed.today.slice(0, 4)}-${800 + index}`,
    received_at: berlinInstant(day(seed, -7 - index), '09:00'),
    status: 'geschlossen' as const,
    closed_reason: 'anderweitig_geloest' as const,
    closed_by: officeId,
    closed_at: berlinInstant(day(seed, -7 - index), '10:00'),
  }));
  await admin.from('client_requests').insert(ready).throwOnError();
  const at = berlinInstant(day(seed, -1), '10:00');
  const customer = (name: string, sent: string) => ({
    organization_id: organizationId,
    created_by: officeId,
    attempt_key: randomUUID(),
    customer_name: name,
    created_at: sent,
    link_issued_at: sent,
  });
  const photos = { link_opened_at: at, photos_at: at };
  await admin
    .from('photo_cases')
    .insert([
      customer('Familie Beispielwald', at),
      { ...customer('Praxis Musterblick', at), link_opened_at: at },
      { ...customer('Bäckerei Musterkorn', at), ...photos },
      { ...customer('Familie Beispieltal', at), ...photos, checked_at: at },
      ...ready.map(({ id, caller_name, received_at }) => ({
        ...customer(caller_name, received_at),
        link_opened_at: received_at,
        received_at,
        request_id: id,
        topic: 'heizung',
      })),
    ])
    .throwOnError();
}
