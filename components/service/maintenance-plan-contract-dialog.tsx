'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import { useRef, useState, type ReactElement } from 'react';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { useServerAction } from '@/hooks/use-server-action';
import type { JobEntityOption } from '@/lib/jobs/option-types';
import { setMaintenancePlanCoverage } from '@/lib/maintenance/actions';
import type { MaintenancePlanItem } from '@/lib/maintenance/types';

const CONTRACT_ERROR_MESSAGES: Record<string, string> = {
  maintenance_stale_version: 'Der Wartungsplan wurde inzwischen geändert. Bitte lade die Seite neu.',
  maintenance_plan_coverage_mismatch:
    'Der gewählte Wartungsvertrag gilt nicht für diesen Kunden und Einsatzort.',
  maintenance_plan_coverage_change_not_allowed:
    'Einem beendeten oder archivierten Wartungsplan ordnest du keinen Vertrag mehr zu.',
};

/** A contract in a picker: its number, its number in the old system, and „Alle Einsatzorte“ when it has no site. */
export function contractOptionLabel(option: JobEntityOption): string {
  return [option.label, option.description, option.siteId === null ? 'Alle Einsatzorte' : undefined]
    .filter(Boolean)
    .join(' · ');
}

/** The plan customer's contracts at the plan's Einsatzort or at all of them, searched on the server. */
function ContractField({
  plan,
  contractId,
  onChange,
}: {
  plan: MaintenancePlanItem;
  contractId: string;
  onChange: (contractId: string) => void;
}): ReactElement {
  const contracts = useJobEntityOptions(
    { kind: 'coverages', clientId: plan.clientId, siteId: plan.siteId },
    contractId ? [contractId] : [],
    currentContract(plan),
  );
  return (
    <Field label="Wartungsvertrag" htmlFor="maintenance-plan-contract" className="py-2">
      <SearchableSelect
        value={contractId}
        onChange={onChange}
        options={contracts.options.map((option) => ({
          value: option.value,
          label: contractOptionLabel(option),
        }))}
        onSearchChange={contracts.onSearchChange}
        loading={contracts.loading}
        loadFailure={contracts.loadFailure}
        onLoadMore={contracts.onLoadMore}
        placeholder="Kein Vertrag"
        searchPlaceholder="Vertrag suchen…"
        emptyMessage="Kein Wartungsvertrag gefunden"
        allowNone
        noneLabel="Kein Vertrag"
      />
    </Field>
  );
}

/** The plan's current contract by its number, so the picker never shows an id while its read runs or fails. */
function currentContract(plan: MaintenancePlanItem): JobEntityOption[] {
  if (!plan.maintenanceCoverageId) return [];
  return [{ value: plan.maintenanceCoverageId, label: plan.coverageNumber ?? 'Wartungsvertrag' }];
}

/** „Vertrag zuordnen“: the plan customer's contracts at the plan's Einsatzort or at all of them, or none. */
export function MaintenancePlanContractDialog({
  open,
  onOpenChange,
  plan,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: MaintenancePlanItem;
  /** Settled by the caller (a live-view refresh). */
  onSaved?: () => void;
}): ReactElement {
  const [contractId, setContractId] = useState(plan.maintenanceCoverageId ?? '');
  const [error, setError] = useState<string | null>(null);
  // One key per choice: a retry of the same choice replays a lost answer, another choice is a new request.
  const attempt = useRef({ contractId: plan.maintenanceCoverageId ?? '', key: crypto.randomUUID() });
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(async () => {
    setError(null);
    if (attempt.current.contractId !== contractId) attempt.current = { contractId, key: crypto.randomUUID() };
    // A lost answer fails like an unexpected refusal; the choice and the retry key stay.
    const result = await setMaintenancePlanCoverage({
      planId: plan.id,
      expectedVersion: plan.version,
      maintenanceCoverageId: contractId || null,
      idempotencyKey: attempt.current.key,
    }).catch(() => ({ success: false as const, error: 'unexpected_error' }));
    if (!result.success) {
      setError(
        describeFailure(
          result.error,
          CONTRACT_ERROR_MESSAGES,
          'Der Wartungsvertrag konnte nicht zugeordnet werden.',
        ),
      );
      return;
    }
    onOpenChange(false);
    showBanner({
      variant: 'success',
      message: contractId ? 'Wartungsvertrag zugeordnet.' : 'Der Plan gehört jetzt zu keinem Vertrag.',
    });
    onSaved?.();
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={isPending}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Vertrag zuordnen</DialogTitle>
          <DialogDescription>
            {plan.planNumber} · {plan.clientName} · {plan.siteName}. Der Plan behält seinen Rhythmus und seine
            Fälligkeiten.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!isPending) void run();
          }}
          noValidate
          className="space-y-4"
        >
          <ContractField plan={plan} contractId={contractId} onChange={setContractId} />
          <ErrorText>{error}</ErrorText>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Abbrechen
            </Button>
            <Button pending={isPending} type="submit" disabled={isPending}>
              Vertrag zuordnen
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
