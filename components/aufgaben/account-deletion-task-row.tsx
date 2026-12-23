import Link from 'next/link';

import { ListRow } from '@/components/ui/list-row';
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
    <ListRow asChild interactive variant="plain">
      <Link
        href={`/mitarbeiter/${task.userId}`}
        aria-label={`Personalakte von ${task.personName} öffnen, ${requested}`}
        data-task-source={task.sourceId}
      >
        <p className="truncate text-sm font-medium">{task.personName}</p>
        <p className="text-xs text-muted-foreground tabular-nums">{requested}</p>
      </Link>
    </ListRow>
  );
}
