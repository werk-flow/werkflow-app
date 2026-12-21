'use client';

import { useRouter } from 'next/navigation';

import { useState, type ReactElement } from 'react';

import { Marker } from '@/components/ui/marker';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import {
  REPLACEMENT_TOO_MANY_PLANS_MESSAGE,
  replacementErrorMessage,
} from '@/lib/installed-equipment/replacement-messages';
import { defaultPlanAction } from '@/lib/installed-equipment/replacement-plan-choice';
import { replacementRenewals, type ReplacementRenewal } from '@/lib/installed-equipment/replacement-renewal';
import type {
  EquipmentRow,
  EquipmentCarryOverInput,
  EquipmentDetail,
  EquipmentListItem,
  EquipmentReplacementPlan,
  EquipmentReplacementPlanAction,
} from '@/lib/installed-equipment/types';
import { formatLocalCalendarDay, parseIsoLocalDate } from '@/lib/utils';
import { EquipmentFormDialog } from './equipment-form-dialog';
import { useReplacementRenewal } from './equipment-replacement-renewal';

const REASON_MESSAGE = 'Bitte begründe, warum der Wartungsplan beim Vorgänger bleibt.';

const PLAN_ACTIONS = [
  { value: 'end', label: 'Endet mit dem alten Gerät' },
  { value: 'carry', label: 'Auf das neue Gerät übernehmen' },
  { value: 'leave', label: 'Bleibt beim Vorgänger' },
] as const satisfies ReadonlyArray<{ value: EquipmentReplacementPlanAction; label: string }>;

/** The control id of a plan's „bleibt beim Vorgänger“ reason. */
function reasonFieldId(planId: string): string {
  return `equipment-carry-reason-${planId}`;
}

/**
 * A component the replacement asks about. Mirrors the component rule of
 * replace_installed_equipment, which refuses a choice set that differs.
 */
function isCarriedComponent(component: EquipmentListItem): boolean {
  return (
    !component.voidedAt &&
    !component.archivedAt &&
    component.state !== 'replaced' &&
    component.state !== 'decommissioned'
  );
}

export type EquipmentCarryOverController = {
  plans: EquipmentReplacementPlan[];
  /** More running plans than one replacement carries; the server refuses the replacement. */
  plansOverflow: boolean;
  components: EquipmentListItem[];
  /** The choice per plan, with its default until the manager picks one. */
  actionOf: (plan: EquipmentReplacementPlan) => EquipmentReplacementPlanAction;
  setAction: (planId: string, action: EquipmentReplacementPlanAction) => void;
  carried: ReadonlyMap<string, boolean>;
  reasons: ReadonlyMap<string, string>;
  setCarried: (id: string, carry: boolean) => void;
  setReason: (planId: string, reason: string) => void;
  /** The choice per plan and component, as replace_installed_equipment takes it. */
  input: EquipmentCarryOverInput;
  /** Missing reasons keyed by control id, in visual order. */
  errors: Record<string, string | undefined>;
  /** The message of a refusal only a replacement raises; undefined for any other code. */
  errorMessage: (error: string | undefined) => string | undefined;
};

/**
 * The replace dialog's choice per running plan and component. A plan ends
 * with the old device by default (defaultPlanAction); a component moves to
 * the successor.
 */
function useEquipmentCarryOver(initial: EquipmentDetail | null | undefined): EquipmentCarryOverController {
  // The plans and components as the dialog opened: a live refresh while it
  // stays open never puts a version the manager did not review into the
  // choices; the server refuses the outdated set instead.
  const [plans] = useState(() => initial?.replacementPlans ?? []);
  const [plansOverflow] = useState(() => initial?.replacementPlansOverflow ?? false);
  const [components] = useState(() => (initial?.components ?? []).filter(isCarriedComponent));
  const [actions, setActions] = useState<ReadonlyMap<string, EquipmentReplacementPlanAction>>(new Map());
  const [carried, setCarriedMap] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [reasons, setReasons] = useState<ReadonlyMap<string, string>>(new Map());
  const isCarried = (id: string) => carried.get(id) ?? true;
  const actionOf = (plan: EquipmentReplacementPlan) => actions.get(plan.id) ?? defaultPlanAction(plan);
  return {
    plans,
    plansOverflow,
    components,
    actionOf,
    setAction: (planId, action) => setActions((current) => new Map(current).set(planId, action)),
    carried,
    reasons,
    setCarried: (id, carry) => setCarriedMap((current) => new Map(current).set(id, carry)),
    setReason: (planId, reason) => setReasons((current) => new Map(current).set(planId, reason)),
    input: {
      plans: plans.map((plan) => ({
        planId: plan.id,
        expectedVersion: plan.version,
        action: actionOf(plan),
        reason: actionOf(plan) === 'leave' ? (reasons.get(plan.id) ?? '').trim() : null,
      })),
      components: components.map((component) => ({
        equipmentId: component.id,
        carry: isCarried(component.id),
      })),
    },
    errorMessage: replacementErrorMessage,
    errors: Object.fromEntries(
      plans.map((plan) => [
        reasonFieldId(plan.id),
        actionOf(plan) === 'leave' && (reasons.get(plan.id) ?? '').trim().length < 3
          ? REASON_MESSAGE
          : undefined,
      ]),
    ),
  };
}

/** „Übernehmen“, named for screen readers with the plan or component it carries (`subjectId`). */
function CarryCheckbox({
  id,
  subjectId,
  checked,
  onChange,
}: {
  id: string;
  subjectId: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}): ReactElement {
  return (
    <span className="flex shrink-0 items-center gap-2">
      <Checkbox
        id={id}
        aria-labelledby={`${id}-label ${subjectId}`}
        checked={checked}
        onCheckedChange={(value) => onChange(value === true)}
      />
      <Label id={`${id}-label`} htmlFor={id} className="text-sm font-normal">
        Übernehmen
      </Label>
    </span>
  );
}

function NextDue({ value }: { value: string }): ReactElement {
  const date = parseIsoLocalDate(value);
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      Nächste Fälligkeit {date ? formatLocalCalendarDay(date, 'date') : value}
      {value < getBusinessTodayIso() && <Marker name="overdue">überfällig</Marker>}
    </span>
  );
}

/** What the chosen action does with the plan, in one sentence. */
function planActionHint(plan: EquipmentReplacementPlan, action: EquipmentReplacementPlanAction): string {
  if (action === 'end') {
    return plan.coversOtherEquipment
      ? 'Der Plan endet auch für die anderen Anlagen, die er umfasst. Offene Fälligkeiten werden mit „Gerät getauscht“ geschlossen.'
      : 'Offene Fälligkeiten werden mit „Gerät getauscht“ geschlossen. Der Vertrag bleibt bestehen.';
  }
  if (action === 'carry')
    return 'Offene Fälligkeiten wandern mit ihrem Datum mit. Der Vertrag bleibt am Plan.';
  return 'Der Plan läuft beim Vorgänger weiter.';
}

/** One running plan with its choice and, when it stays on the predecessor, its reason. */
function CarryPlanRow({
  plan,
  action,
  reason,
  error,
  onAction,
  onReason,
}: {
  plan: EquipmentReplacementPlan;
  action: EquipmentReplacementPlanAction;
  reason: string;
  error: string | undefined;
  onAction: (action: EquipmentReplacementPlanAction) => void;
  onReason: (value: string) => void;
}): ReactElement {
  const selectId = `equipment-plan-action-${plan.id}`;
  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="min-w-0 text-sm">
        <p id={`${selectId}-subject`} className="font-medium">
          Wartungsplan {plan.planNumber} · {plan.templateName}
        </p>
        <div className="mt-0.5 space-y-0.5 text-xs text-muted-foreground">
          {plan.contract?.coverageNumber && <p>Wartungsvertrag {plan.contract?.coverageNumber}</p>}
          {plan.nextDueDate && <NextDue value={plan.nextDueDate} />}
        </div>
      </div>
      <Field label="Was passiert mit dem Plan?" htmlFor={selectId}>
        <Select
          value={action}
          onValueChange={(value) => {
            const chosen = PLAN_ACTIONS.find((option) => option.value === value);
            if (chosen) onAction(chosen.value);
          }}
        >
          <SelectTrigger aria-describedby={`${selectId}-subject ${selectId}-hint`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PLAN_ACTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <p id={`${selectId}-hint`} className="text-xs text-muted-foreground">
        {planActionHint(plan, action)}
      </p>
      {action === 'leave' && (
        <Field
          label="Warum bleibt der Plan beim Vorgänger?"
          htmlFor={reasonFieldId(plan.id)}
          required
          error={error}
        >
          <Textarea
            value={reason}
            onChange={(event) => onReason(event.target.value)}
            placeholder="z. B. Die Abgasmessung bleibt am alten Gerät."
          />
        </Field>
      )}
    </div>
  );
}

/** The plans and components of the replaced Anlage, each with its carry-over choice. */
function EquipmentCarryOverSection({
  controller,
  showErrors,
}: {
  controller: EquipmentCarryOverController;
  showErrors: boolean;
}): ReactElement | null {
  const { plans, plansOverflow, components, carried, reasons, setCarried, setReason, errors } = controller;
  const { actionOf, setAction } = controller;
  // Hidden while empty: the replaced Anlage has no plan and no component to decide on.
  if (plans.length === 0 && components.length === 0) return null;
  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby="equipment-carry-over-title">
      <div>
        <h3 id="equipment-carry-over-title" className="text-sm font-semibold">
          Wartungspläne und Komponenten
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Wähle für jeden Wartungsplan, ob er mit dem alten Gerät endet, auf das neue Gerät übernommen wird
          oder beim Vorgänger bleibt. Erledigte Wartungen bleiben beim Vorgänger.
        </p>
      </div>
      {plansOverflow && (
        <p
          role="note"
          className="rounded-md border border-warning-line bg-warning-soft p-3 text-sm text-warning-soft-foreground"
        >
          {REPLACEMENT_TOO_MANY_PLANS_MESSAGE}
        </p>
      )}
      {plans.map((plan) => (
        <CarryPlanRow
          key={plan.id}
          plan={plan}
          action={actionOf(plan)}
          reason={reasons.get(plan.id) ?? ''}
          error={showErrors ? errors[reasonFieldId(plan.id)] : undefined}
          onAction={(action) => setAction(plan.id, action)}
          onReason={(value) => setReason(plan.id, value)}
        />
      ))}
      {components.map((component) => (
        <div
          key={component.id}
          className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <p id={`equipment-carry-component-${component.id}-subject`} className="min-w-0 text-sm">
            <span className="font-medium">Komponente {component.name}</span>
            <span className="block text-xs text-muted-foreground">{component.equipmentNumber}</span>
          </p>
          <CarryCheckbox
            id={`equipment-carry-component-${component.id}`}
            subjectId={`equipment-carry-component-${component.id}-subject`}
            checked={carried.get(component.id) ?? true}
            onChange={(checked) => setCarried(component.id, checked)}
          />
        </div>
      ))}
    </section>
  );
}

/**
 * „Anlage ersetzen“: the equipment form in replace mode with the choice per
 * plan and component. It mounts when the dialog opens, so the choice starts
 * from the plans and components shown at that moment.
 */
export function EquipmentReplaceDialog({
  open,
  onOpenChange,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: EquipmentDetail;
}): ReactElement {
  const router = useRouter();
  const controller = useEquipmentCarryOver(initial);
  const [outcome, setOutcome] = useState<{
    successor: EquipmentRow;
    replacementKey: string;
    renewals: ReplacementRenewal[];
  } | null>(null);
  function leave(): void {
    onOpenChange(false);
    if (outcome) router.push(`/service/anlagen/${encodeURIComponent(outcome.successor.equipment_number)}`);
  }
  const renewal = useReplacementRenewal({
    predecessor: initial,
    replacementKey: outcome?.replacementKey ?? null,
    successor: outcome?.successor ?? null,
    renewals: outcome?.renewals ?? [],
    onLeave: leave,
  });
  return (
    <>
      <EquipmentFormDialog
        open={open && renewal.formOpen}
        onOpenChange={(next) => {
          if (next) return;
          if (outcome) leave();
          else onOpenChange(false);
        }}
        mode="replace"
        initial={initial}
        carryOver={{
          controller,
          render: (showErrors) => (
            <EquipmentCarryOverSection controller={controller} showErrors={showErrors} />
          ),
          result: renewal.result,
          onReplaced: (successor, replacementKey) => {
            const renewals = replacementRenewals(controller.plans, controller.actionOf);
            if (renewals.length === 0) return false;
            setOutcome({ successor, replacementKey, renewals });
            return true;
          },
        }}
      />
      {renewal.dialogs}
    </>
  );
}
