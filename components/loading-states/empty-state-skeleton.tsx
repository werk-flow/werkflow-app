import { Skeleton } from '@/components/ui/skeleton';

/** An empty state's place while its page loads, in its layout (components/ui/empty-state.tsx) and with its words. */
export function EmptyStateSkeleton({
  title,
  reason,
  nextStep,
}: Record<'title' | 'reason' | 'nextStep', string>) {
  return (
    <div className="flex flex-col items-start gap-1.5 py-4 wrap-anywhere">
      <Skeleton className="text-sm font-semibold">
        <span className="invisible">{title}</span>
      </Skeleton>
      <Skeleton className="max-w-md text-action">
        <span className="invisible">{`${reason} ${nextStep}`}</span>
      </Skeleton>
    </div>
  );
}
