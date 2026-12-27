import { AlertTriangle, CircleCheck, CircleHelp } from 'lucide-react';
import { statusMarkColor } from '@/components/auftraege/status-classes';
import { Skeleton } from '@/components/ui/skeleton';
import type { ReadinessDimension } from '@/lib/dispatch/types';

const icons = { ok: CircleCheck, warning: AlertTriangle, unknown: CircleHelp };

/** The six checks share their icon, label and detail slots with the pending rows. */
export function ReadinessDimensions({ dimensions }: { dimensions: ReadinessDimension[] | undefined }) {
  return (
    <div aria-busy={!dimensions}>
      {!dimensions && (
        <span role="status" className="sr-only">
          Bereitschaft wird geprüft.
        </span>
      )}
      <ul className="divide-y text-sm">
        {(dimensions ?? Array<undefined>(6).fill(undefined)).map((dimension, index) => {
          const Icon = icons[dimension?.state ?? 'unknown'];
          return (
            <li
              key={dimension?.key ?? index}
              data-readiness-key={dimension?.key}
              data-readiness-state={dimension?.state}
              className="flex items-start gap-1.5 py-2"
            >
              {dimension ? (
                <Icon
                  aria-hidden
                  className={`mt-0.5 size-4 shrink-0 ${statusMarkColor('readiness', dimension.state)}`}
                  data-readiness-icon={dimension.state}
                />
              ) : (
                <Skeleton className="mt-0.5 size-4 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                {dimension ? (
                  <>
                    <p className="font-medium">
                      {dimension.label}
                      {dimension.state === 'unknown' && (
                        <span className="text-xs font-normal text-muted-foreground"> (nicht bewertet)</span>
                      )}
                    </p>
                    {dimension.details.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                        {dimension.details.map((detail, i) => (
                          <li key={i}>{detail}</li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <>
                    <Skeleton className="h-5 w-1/3" />
                    <Skeleton className="mt-1 h-4 w-2/3" />
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
