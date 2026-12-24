import { createAdminClient, persisted, type Persisted } from './shared';

type PersistedTimeOperation = Persisted<{
  actor: string | null;
  organization: string;
  capturedAt: string | null;
  session: { person: string; organization: string; startedAt: string | null; endedAt: string | null };
}>;

/** For whom, where and at which time the server recorded an operation, with the session it belongs to; null if it did not. */
export async function recordedOperation(operationId: string): Promise<PersistedTimeOperation | null> {
  const admin = createAdminClient();
  const { data: operation } = await admin
    .from('time_operations')
    .select('actor_id, organization_id, captured_at, resulting_session_id')
    .eq('id', operationId)
    .maybeSingle()
    .throwOnError();
  if (!operation) return null;
  const { data: session } = await admin
    .from('time_sessions')
    .select('user_id, organization_id, started_at, ended_at')
    .eq('id', operation.resulting_session_id ?? '')
    .single()
    .throwOnError();
  const instant = (time: string | null): string | null => time && new Date(time).toISOString();
  return persisted({
    actor: operation.actor_id,
    organization: operation.organization_id,
    capturedAt: instant(operation.captured_at),
    session: {
      person: session.user_id,
      organization: session.organization_id,
      startedAt: instant(session.started_at),
      endedAt: instant(session.ended_at),
    },
  });
}

/** How many clock sessions the server holds of a person, in every organization. */
export async function countSessions(userId: string): Promise<number> {
  const { count } = await createAdminClient()
    .from('time_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .throwOnError();
  return count ?? 0;
}
