import { Marker } from '@/components/ui/marker';
import type { PlanningConflict } from '@/lib/planning/types';
import { formatGermanDate } from '@/lib/utils';

export function PlanningConflicts({ conflicts }: { conflicts: PlanningConflict[] }) {
  return (
    <ul className="space-y-2">
      {conflicts.map((conflict, index) => (
        <li key={`${conflict.kind}-${conflict.employeeRecordId}-${conflict.localDate}-${index}`}>
          <Marker name="review" wrap>
            <span>
              {conflict.employeeName ? `${conflict.employeeName}: ` : ''}
              {conflict.message}
              {conflict.localDate ? ` (${formatGermanDate(conflict.localDate)})` : ''}
            </span>
          </Marker>
        </li>
      ))}
    </ul>
  );
}
