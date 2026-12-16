import type { ReactElement } from 'react';

import { StatusPill, type StatusPillProps } from '@/components/ui/badge';
import { Marker } from '@/components/ui/marker';
import { JOB_PRIORITY_LABELS, type JobPriority } from '@/lib/jobs/types';

/**
 * A job's priority: „Hoch“ is a marker, the others are a quiet pill. A function and no component, because
 * every list row shows one and lab counts count components.
 */
export function jobPriorityMark(
  priority: JobPriority,
  {
    size = 'md',
    label = JOB_PRIORITY_LABELS[priority],
  }: Pick<StatusPillProps, 'size'> & { label?: string } = {},
): ReactElement {
  return priority === 'hoch' ? (
    <Marker name="high" secondary={size === 'xs'}>
      {label}
    </Marker>
  ) : (
    <StatusPill domain="priority" state={priority} size={size}>
      {label}
    </StatusPill>
  );
}
