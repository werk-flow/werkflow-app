import { Fragment } from 'react';
import { OfficeJobLoading } from '@/components/auftraege/job-detail/job-detail-content-loader';
import FieldJobLoading from '@/components/auftraege/work-pack/field-job-loading';
import { DetailColumns } from '@/components/shared/detail-columns';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';

export default function StandaloneJobLoading() {
  return <FieldJobLoading office={<OfficeJobLoading />} />;
}

// Every save includes this boundary. The repeated rows can share their
// serialized element while each position keeps its own React key.
const metadataRow = (
  <div className="grid gap-0.5">
    <Skeleton className="h-3 w-24" />
    <Skeleton className="h-5 w-full max-w-[200px]" />
  </div>
);
const employeeRow = (
  <div className="flex items-center gap-3 py-2">
    <Skeleton className="size-8 rounded-full" />
    <Skeleton className="h-4 w-32" />
    <Skeleton className="h-4 w-16 rounded-full" />
  </div>
);
const card = <Skeleton className="h-24 w-full rounded-lg" />;
const icon = <Skeleton className="size-5" />;

// The nested route keeps its own field placeholder.
export function JobDetailLoading() {
  return <FieldJobLoading office={<OfficeJobLoading nested />} field={<ProjectFieldLoading />} />;
}

function ProjectFieldLoading() {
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
        actions={<Skeleton className="size-8" />}
      />

      {/* The page's own columns, so the skeleton switches where the page switches */}
      <PageBody>
        <DetailColumns layout="halves">
          {/* Left column */}
          <div className="space-y-6">
            {/* Metadata card */}
            <div className="rounded-lg border bg-card p-4 sm:p-5">
              <Skeleton className="mb-3 h-4 w-20" />
              <div className="grid gap-3">
                {Array.from({ length: 10 }, (_, i) => (
                  <Fragment key={i}>{metadataRow}</Fragment>
                ))}
              </div>
            </div>
            {/* Steps: one block, because every answer to a tick carries this markup */}
            <Skeleton className="h-48 w-full rounded-lg" />
            {/* Client card */}
            <div className="rounded-lg border bg-card p-4">
              <div className="flex items-start gap-3">
                {icon}
                <div className="space-y-1">
                  <Skeleton className="h-5 w-32" />
                  <Skeleton className="h-3 w-48" />
                </div>
              </div>
            </div>
            {/* Employees section */}
            <div className="rounded-lg border bg-card p-4">
              <Skeleton className="mb-3 h-5 w-40" />
              {Array.from({ length: 3 }, (_, i) => (
                <Fragment key={i}>{employeeRow}</Fragment>
              ))}
            </div>
          </div>

          {/* Right column */}
          <div className="space-y-6">
            {/* Project link */}
            <div className="rounded-lg border bg-card p-4">
              <div className="flex items-start gap-3">
                {icon}
                <div className="space-y-1">
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
            </div>
            {/* Placeholders */}
            {card}
            {card}
            {card}
          </div>
        </DetailColumns>
      </PageBody>
    </PageShell>
  );
}
