import { RoleLoading } from '@/components/organization/organization-context';
import { PROJECT_JOB_ROW_HEIGHT, RecordRow } from '@/components/shared/record-rows';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const status = <span className="h-5.5 w-20" />;
const officeRows = (
  <div className="@container divide-y">
    {[
      ['64%', '40%'],
      ['48%', '52%'],
      ['72%', '34%'],
    ].map(([title, detail]) => (
      <ListRow
        key={title}
        variant="record"
        skeleton
        className={cn('flex items-center gap-3', PROJECT_JOB_ROW_HEIGHT)}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-3.5" style={{ width: title }} />
          <Skeleton className="h-3" style={{ width: detail }} />
        </div>
        <Skeleton className="h-5.5 w-21 shrink-0 rounded-sm" />
      </ListRow>
    ))}
  </div>
);

export function ProjectJobRowsLoading() {
  return (
    <RoleLoading
      office={officeRows}
      field={
        <div className="divide-y">
          {Array.from({ length: 3 }, (_, i) => (
            <RecordRow key={i} kind="dated" loading date="" time=" " title="" meta=" " status={status} />
          ))}
        </div>
      }
    />
  );
}
