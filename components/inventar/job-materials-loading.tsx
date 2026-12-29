import { SectionTitle } from '@/components/shared/section-title';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

function materialRow(title: number, detail: number) {
  return (
    <ListRow
      variant="record"
      skeleton
      className="flex min-h-13 flex-col justify-center gap-1.5 border-b last:border-b-0"
    >
      <Skeleton className="h-3.5" style={{ width: title + '%' }} />
      <Skeleton className="h-3" style={{ width: detail + '%' }} />
    </ListRow>
  );
}

export const jobMaterialsLoading = (
  <section aria-label="Material">
    <SectionTitle as="h2" className="mb-2.5 min-h-11 text-foreground md:min-h-9">
      Material
    </SectionTitle>
    {materialRow(64, 40)}
    {materialRow(48, 52)}
    {materialRow(72, 34)}
    {materialRow(56, 46)}
  </section>
);
