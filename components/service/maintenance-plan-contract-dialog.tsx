'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import { useRef, useState, type ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { useBanner } from '@/components/ui/banner';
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
function contractOptionLabel(option: JobEntityOption): string {
  return [option.label, option.description, option.siteId === null ? 'Alle Einsatzorte' : undefined]
    .filter(Boolean)
    .join(' · ');
}

/** The plan customer's contracts at the plan's Einsatzort or at all of them, searched on the server. */
export function MaintenanceContractPicker({
  clientId,
  siteId,
  contractId,
  onChange,
  disabled = false,
  known,
}: {
  clientId: string;
  siteId: string;
  contractId: string;
  onChange: (contractId: string) => void;
  disabled?: boolean;
  known?: JobEntityOption[];
}): ReactElement {
  const contracts = useJobEntityOptions(
    { kind: 'coverages', clientId: clientId || undefined, siteId: siteId || undefined },
    contractId ? [contractId] : [],
    known,
  );
  return (
    <SearchableSelect
      disabled={disabled}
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
  );
}

/** The plan's current contract by its number, so the picker never shows an id while its read runs or fails. */
function currentContract(plan: MaintenancePlanItem): JobEntityOption[] {
  if (!plan.maintenanceCoverageId) return [];
  return [{ value: plan.maintenanceCoverageId, label: plan.coverageNumber ?? 'Wartungsvertrag' }];
}

type ContractDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: MaintenancePlanItem;
  /** Settled by the caller (a live-view refresh). */
  onSaved?: () => void;
};

function usePlanContract({ onOpenChange, plan, onSaved }: ContractDialogProps) {
  const [contractId, setContractId] = useState(plan.maintenanceCoverageId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState<string | null>(null);
  const contractError =
    mismatch === contractId ? CONTRACT_ERROR_MESSAGES.maintenance_plan_coverage_mismatch : undefined;
  // One key per choice: a retry of the same choice replays a lost answer, another choice is a new request.
  const attempt = useRef({ contractId: plan.maintenanceCoverageId ?? '', key: crypto.randomUUID() });
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(async () => {
    setError(null);
    setMismatch(null);
    if (attempt.current.contractId !== contractId) attempt.current = { contractId, key: crypto.randomUUID() };
    // A lost answer fails like an unexpected refusal; the choice and the retry key stay.
    const result = await setMaintenancePlanCoverage({
      planId: plan.id,
      expectedVersion: plan.version,
      maintenanceCoverageId: contractId || null,
      idempotencyKey: attempt.current.key,
    }).catch(() => ({ success: false as const, error: 'unexpected_error' }));
    if (!result.success) {
      if (result.error === 'maintenance_plan_coverage_mismatch') {
        setMismatch(contractId);
        return;
      }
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
  return { contractId, setContractId, contractError, error, isPending, run };
}

/** Assign a contract at the plan's site, one for all sites, or none. */
export function MaintenancePlanContractDialog(props: ContractDialogProps): ReactElement {
  const { open, onOpenChange, plan } = props;
  const { contractId, setContractId, contractError, error, isPending, run } = usePlanContract(props);
  const fields = (
    <Field density="form" label="Wartungsvertrag" htmlFor="maintenance-plan-contract" error={contractError}>
      <MaintenanceContractPicker
        clientId={plan.clientId}
        siteId={plan.siteId}
        contractId={contractId}
        onChange={setContractId}
        known={currentContract(plan)}
      />
    </Field>
  );
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Vertrag zuordnen"
      description={`${plan.planNumber} · ${plan.clientName} · ${plan.siteName}. Der Plan behält seinen Rhythmus und seine Fälligkeiten.`}
      showDescriptionOnPhone
      size="form"
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [{ fields }],
          onSubmit(event) {
            const picker = event.currentTarget.elements.namedItem('maintenance-plan-contract');
            if (picker instanceof HTMLElement) picker.focus();
            void run();
          },
          submit: { label: 'Vertrag zuordnen', pending: isPending },
          error,
        },
      }}
    />
  );
}
