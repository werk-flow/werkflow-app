import { jobSectionHeading } from '@/components/auftraege/shared/job-section-heading';
import { RecordBody, RecordRow } from '@/components/shared/record-rows';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { ListRow } from '@/components/ui/list-row';
import { formatQuantity } from '@/lib/document-rendering/format';
import type { FieldScopeLine, FieldScopeOrder } from '@/lib/orders/types';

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
    <section aria-label="Auftragsumfang" className="text-sm wrap-anywhere">
      {jobSectionHeading({ title: 'Auftragsumfang', count: 0 })}
      {scope.map((order, index) => (
        <ListRow
          // A change „nach Aufwand“ carries its order's number, so the place keeps keys apart.
          key={`${order.workKind}-${order.offerNumber}-${index}`}
          variant="record"
          className="border-b last:border-b-0"
        >
          <RecordBody>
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
              <div key={section.number}>
                <p className="font-medium">{`${section.number}. ${section.title}`}</p>
                <ul className="divide-y">{section.lines.map(scopeLine)}</ul>
              </div>
            ))}
          </RecordBody>
        </ListRow>
      ))}
    </section>
  );
}

function scopeLine(line: FieldScopeLine, index: number) {
  const position = line.kind === 'position';
  const description = line.description ? (
    <span className="whitespace-pre-line">{line.description}</span>
  ) : null;
  return (
    <li key={position ? line.number : `text-${index}`}>
      <RecordRow
        kind="line"
        title={position ? `${line.number} ${line.name}` : line.name}
        amount={position ? `${formatQuantity(line.quantity)} ${line.unitLabel}` : ''}
        details={[description]}
      />
    </li>
  );
}
