import { RotateCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { FailureIcon } from '@/components/ui/kind-icon';
import { cn } from '@/lib/utils';

/**
 * The look of a failed region without its state. A region renders `SectionError`, which adds the pending retry
 * and its focus. Only `app/error.tsx` renders this one: it stands in the first load of every page, and there
 * the write hooks behind the retry cost every page 3 KB (`lab.office.cold-start`).
 */
export function SectionErrorView({
  title,
  children,
  retry,
  retryRef,
  held = false,
  className,
  ref,
}: {
  title: string;
  children: React.ReactNode;
  retry?:
    | {
        label: 'Erneut versuchen' | 'Erneut senden';
        onClick: () => void;
        pending?: boolean;
      }
    | undefined;
  retryRef?: React.Ref<HTMLButtonElement> | undefined;
  held?: boolean;
  className?: string | undefined;
  ref?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      {...(held
        ? { role: 'status', 'data-slot': 'held-error' }
        : { role: 'alert', 'data-slot': 'section-error' })}
      className={cn('flex items-start gap-3.5 py-4', className)}
    >
      <FailureIcon blocked={!retry && !held} />
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p className="text-sm font-semibold">{title}</p>
        <div className="mt-0.5 max-w-md text-action text-muted-foreground">{children}</div>
        {retry && (
          <Button
            ref={retryRef}
            type="button"
            size="sm"
            variant="outline"
            pending={retry.pending ?? false}
            onClick={retry.onClick}
            className="mt-2.5"
          >
            <RotateCw aria-hidden="true" />
            {retry.label}
          </Button>
        )}
      </div>
    </div>
  );
}
