import { TaskLink } from './task-link';
import type { AttentionTask } from '@/lib/attention/types';
import { formatGermanDate } from '@/lib/utils';

/** A member who asked for their account to be deleted; the personnel record holds the end of the membership. */
export function AccountDeletionTaskRow({
  task,
}: {
  task: Extract<AttentionTask, { sourceType: 'account_deletion_request' }>;
}) {
  const requested = `Löschung angefragt am ${formatGermanDate(task.requestedAt)}`;
  return (
    <TaskLink
      title={task.personName}
      href={`/mitarbeiter/${task.userId}`}
      ariaLabel={`Personalakte von ${task.personName} öffnen, ${requested}`}
      sourceId={task.sourceId}
    >
      <p className="text-xs text-muted-foreground tabular-nums">{requested}</p>
    </TaskLink>
  );
}
