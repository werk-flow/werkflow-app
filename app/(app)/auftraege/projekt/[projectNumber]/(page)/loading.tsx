import { OfficeProjectLoading } from '@/components/auftraege/project-detail/office-project-loader';
import FieldJobLoading from '@/components/auftraege/work-pack/field-job-loading';
import { DetailColumns } from '@/components/shared/detail-columns';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList } from '@/components/ui/skeleton-table';

export default function ProjectDetailLoading() {
  return <FieldJobLoading office={<OfficeProjectLoading />} field={<EmployeeProjectLoading />} />;
}

/** The page of an assigned employee, and the office's first frame while its own view is a download. */
function EmployeeProjectLoading() {
  return (
    <PageShell>
      <PageHeader
        breadcrumbs={[{ label: 'Aufträge', href: '/auftraege' }]}
        title={<Skeleton className="h-7 w-48 sm:h-8" />}
        badges={
          <>
            <Skeleton className="h-5 w-24 rounded-full" />
            <Skeleton className="h-5 w-14 rounded-full" />
          </>
        }
      />

      {/* The page's own columns, so the skeleton switches where the page switches */}
      <PageBody>
        <DetailColumns layout="facts-and-work">
          {/* Left column */}
          <ProjectDetailLoadingFacts />

          {/* Right column */}
          <ProjectDetailLoadingWork />
        </DetailColumns>
      </PageBody>
    </PageShell>
  );
}

function ProjectDetailLoadingFacts() {
  return (
    <div className="space-y-6">
      {/* Metadata card */}
      <Card className="block p-4 sm:p-5">
        <Skeleton className="mb-3 h-4 w-20" />
        <div className="grid gap-3">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="grid gap-0.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-5 w-full max-w-[200px]" />
            </div>
          ))}
        </div>
      </Card>
      {/* Client card */}
      <Card className="block p-4">
        <div className="flex items-start gap-3">
          <Skeleton className="size-5" />
          <div className="space-y-1">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
        </div>
      </Card>
    </div>
  );
}

function ProjectDetailLoadingWork() {
  return (
    <div className="space-y-6">
      {/* Progress hero */}
      <Card className="block bg-panel p-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-8 w-14 rounded-full" />
        </div>
        <Skeleton className="mt-4 h-3 w-full rounded-full" />
        <div className="mt-3 flex gap-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-28" />
        </div>
      </Card>
      {/* Child jobs: a list of link rows, so the placeholders hover too */}
      <Card className="block p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-7 w-20" />
        </div>
        <SkeletonList count={4} interactive className="p-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-40" />
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <Skeleton className="h-4 w-24 rounded-full" />
              <Skeleton className="h-4 w-14 rounded-full" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
        </SkeletonList>
      </Card>
      {/* Placeholder sections */}
      <Skeleton className="h-24 w-full rounded-lg" />
      <Skeleton className="h-24 w-full rounded-lg" />
    </div>
  );
}
