import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { SUPPORT_AREA, SUPPORT_QUEUE_CRUMB, SUPPORT_QUEUE_TITLE } from '@/components/support/report-labels';
import { SupportQueueSkeleton } from '@/components/support/support-queue-columns';
import { Skeleton } from '@/components/ui/skeleton';

export { SUPPORT_AREA, SUPPORT_QUEUE_CRUMB, SUPPORT_QUEUE_TITLE };
export const SUPPORT_QUEUE_SUBTITLE = 'Die Meldungen aller Organisationen, die älteste zuerst.';
export const SUPPORT_FILING_TITLE = 'Meldung aufnehmen';
export const SUPPORT_FILING_SUBTITLE =
  'Für jemanden, der angerufen hat. Die Person sieht die Meldung danach in „Meine Meldungen“.';

/** Mirrors the queue page: its header and the list's own skeleton. */
export function SupportQueuePageSkeleton() {
  return (
    <PageShell>
      <PageHeader
        eyebrow={SUPPORT_AREA}
        title={SUPPORT_QUEUE_TITLE}
        subtitle={SUPPORT_QUEUE_SUBTITLE}
        actions={
          <div className="flex items-center gap-2">
            <Skeleton className="size-8" />
            <Skeleton className="h-9 w-40" />
          </div>
        }
      />
      <PageBody>
        <SupportQueueSkeleton />
      </PageBody>
    </PageShell>
  );
}

/** The filing form's fields. */
export function SupportFilingFormSkeleton() {
  return (
    <div className="space-y-4">
      {['w-28', 'w-40', 'w-56'].map((labelWidth, index) => (
        <div key={labelWidth} className="grid gap-2">
          <Skeleton className={`h-4 ${labelWidth}`} />
          <Skeleton className={index === 2 ? 'h-16 w-full' : 'h-9 w-full'} />
        </div>
      ))}
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-9 w-44" />
    </div>
  );
}

/** Mirrors the filing page. */
export function SupportFilingPageSkeleton() {
  return (
    <PageShell>
      <PageHeader
        eyebrow={SUPPORT_AREA}
        breadcrumbs={[SUPPORT_QUEUE_CRUMB, { label: SUPPORT_FILING_TITLE }]}
        title={SUPPORT_FILING_TITLE}
        subtitle={SUPPORT_FILING_SUBTITLE}
      />
      <PageBody maxWidth="content">
        <SupportFilingFormSkeleton />
      </PageBody>
    </PageShell>
  );
}
