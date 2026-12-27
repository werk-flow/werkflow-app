import { Send } from 'lucide-react';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

/** A visit awaiting dispatch, with its date, delivery state and two actions. */
export function DispatchVisitsLoading() {
  return (
    <div role="status" aria-busy="true" className="min-w-0">
      <span className="sr-only">Einsätze werden geladen …</span>
      {[0, 1, 2].map((key) => (
        <div key={key} className="flex items-start gap-1.5 border-b py-3" aria-hidden>
          <Skeleton className="mt-0.5 size-4 shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col">
            <Skeleton className="my-0.5 h-4 w-3/4" />
            <Skeleton className="my-0.5 h-3 w-1/2" />
            <Skeleton className="mt-1 h-4 w-1/3" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <ButtonSkeleton variant="outline" size="sm">
                <Send className="size-3.5" />
                Einsatz senden
              </ButtonSkeleton>
              <ButtonSkeleton variant="outline" size="sm">
                Zusage erfassen
              </ButtonSkeleton>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
