'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Progress } from '@/components/ui/progress';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type { InventorySupplier } from '@/lib/inventory/types';
import { OmdPreviewView, useOmdRefresh, type RefreshStep } from './omd-refresh-dialog';

function refreshDescription(step: RefreshStep, supplierName: (id: string) => string): string {
  if (step.kind === 'preview')
    return `Vorschau der Preise von ${supplierName(step.supplierId)}. Noch ist nichts übernommen.`;
  return 'Fragt die heutigen Preise aller Artikel ab, deren bevorzugter Lieferant dieser Großhändler ist.';
}

/** How many of the wholesaler's articles are asked for so far. */
function RefreshProgress({ read, total }: { read: number; total: number }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground" role="status">
        Die Preise werden abgefragt … {read.toLocaleString('de-DE')} von {total.toLocaleString('de-DE')}{' '}
        Artikeln
      </p>
      <Progress label="Abgefragte Artikel" value={(100 * read) / total} />
    </div>
  );
}

/** „Preise vom Großhandel holen“: every own article of one wholesaler, with the preview before „Übernehmen“. */
export function OmdRefreshDialog({
  open,
  onOpenChange,
  suppliers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suppliers: readonly Pick<InventorySupplier, 'id' | 'name'>[];
}) {
  const refresh = useOmdRefresh(onOpenChange);
  const { step, isPending, progress } = refresh;
  const supplierName = (id: string) => suppliers.find((supplier) => supplier.id === id)?.name ?? '';
  const fields =
    step.kind === 'preview' ? (
      <OmdPreviewView preview={step.preview} />
    ) : (
      <Field
        density="form"
        label="Großhändler"
        htmlFor="omd-refresh-supplier"
        required
        error={refresh.supplierError}
      >
        <SearchableSelect
          options={suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))}
          value={refresh.supplierId}
          onChange={refresh.setSupplierId}
          placeholder="Großhändler wählen"
          searchPlaceholder="Großhändler suchen …"
          emptyMessage="Kein Großhändler gefunden."
          disabled={isPending}
        />
      </Field>
    );
  return (
    <DialogLayout
      open={open}
      onOpenChange={refresh.close}
      size="3xl"
      title="Preise vom Großhandel holen"
      description={refreshDescription(step, supplierName)}
      state={{
        kind: 'form',
        // The phone hides a form's own „Abbrechen“; dropping a preview stays in reach there.
        cancel: false,
        secondaryAction: {
          variant: 'ghost',
          label: step.kind === 'preview' ? 'Verwerfen' : 'Abbrechen',
          onClick: () => refresh.close(false),
        },
        form: {
          kind: 'ready',
          sections: [{ fields }],
          feedback: progress && <RefreshProgress {...progress} />,
          error: refresh.error,
          onSubmit: () => void refresh.submit(),
          submit: {
            label: step.kind === 'preview' ? 'Übernehmen' : 'Preise abfragen',
            pending: isPending,
          },
        },
      }}
    />
  );
}
