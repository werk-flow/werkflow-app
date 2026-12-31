import { jobSectionHeading } from '@/components/auftraege/shared/job-section-heading';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { formatQuantity } from '@/lib/document-rendering/format';
import type { FieldScopeOrder } from '@/lib/orders/types';

/**
 * „Auftragsumfang“ for the field worker and the project lead: what the
 * customer ordered, then each released Nachtrag, as text, quantity and unit,
 * never a price. Work without an order shows nothing.
 */
export function FieldScopeSection({ scope }: { scope: FieldScopeOrder[] | 'failed' }) {
  if (scope === 'failed') {
    return <RegionLoadError title="Der Auftragsumfang konnte nicht geladen werden" />;
  }
  // Hidden while empty: work without an order has no agreed scope.
  if (scope.length === 0) return null;
  return (
    <section aria-label="Auftragsumfang" className="min-w-0">
      {jobSectionHeading({ title: 'Auftragsumfang', count: 0 })}
      {scope.map((order, index) => (
        <div
          // A change „nach Aufwand“ carries its order's number, so the place keeps keys apart.
          key={`${order.workKind}-${order.offerNumber}-${index}`}
          className="space-y-3 border-b py-3 text-sm last:border-b-0"
        >
          {order.change ? (
            <p className="font-medium">
              {order.timeAndMaterial
                ? 'Nachtrag nach Aufwand · freigegeben'
                : `Nachtrag ${order.offerNumber} · freigegeben`}
            </p>
          ) : (
            order.workKind === 'project' && (
              <p className="text-muted-foreground">Umfang des ganzen Projekts</p>
            )
          )}
          {order.sections.map((section) => (
            <div key={section.number} className="space-y-1">
              <p className="font-medium wrap-anywhere">{`${section.number}. ${section.title}`}</p>
              <ul className="divide-y">
                {section.lines.map((line, index) => (
                  <li
                    key={line.kind === 'position' ? line.number : `text-${index}`}
                    className="flex justify-between gap-4 py-1.5"
                  >
                    <span className="min-w-0 wrap-anywhere">
                      {line.kind === 'position' ? `${line.number} ${line.name}` : line.name}
                      {line.description && (
                        <span className="block whitespace-pre-line text-muted-foreground">
                          {line.description}
                        </span>
                      )}
                    </span>
                    {line.kind === 'position' && (
                      <span className="shrink-0 tabular-nums">{`${formatQuantity(line.quantity)} ${line.unitLabel}`}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
