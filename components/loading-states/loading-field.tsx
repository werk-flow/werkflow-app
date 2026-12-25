import { Skeleton } from '@/components/ui/skeleton';

/** A labelled field while it loads. `Field` is client code, which a loading page would bring before its page. */
export function LoadingField({ label }: { label: string }) {
  return (
    <div className="grid gap-1.5">
      <p className="text-action leading-normal font-medium">{label}</p>
      <Skeleton className="h-11 md:h-9" />
    </div>
  );
}
