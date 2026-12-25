'use client';

import { Plus } from 'lucide-react';

import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import type { PersonnelLifecycleView } from '@/lib/personnel/lifecycle-actions';
import { REQUIREMENT_STATE_LABELS } from '@/lib/personnel/lifecycle';

import { formatLifecycleDate } from './personnel-lifecycle-dates';
import { LifecycleHeading, LifecycleRow, LifecycleRowActions } from './personnel-lifecycle-overview';
import type {
  PersonnelLifecyclePlan,
  PersonnelLifecycleRequirements,
} from './use-personnel-lifecycle-onboarding';
import type { PersonnelLifecycleController } from './use-personnel-lifecycle-view';

type PersonnelLifecycleOnboardingListProps = {
  lifecycle: PersonnelLifecycleController;
  plan: PersonnelLifecyclePlan;
  requirements: PersonnelLifecycleRequirements;
  canManage: boolean;
};

export function PersonnelLifecycleOnboardingList({
  lifecycle,
  plan,
  requirements,
  canManage,
}: PersonnelLifecycleOnboardingListProps) {
  const { mutationDisabled, setError, setFieldErrors } = lifecycle;
  const { setPlanOpen } = plan;
  const { currentPlan, incompleteRequirements, setRequirementOpen } = requirements;

  function openDialog(open: (value: true) => void): void {
    setError(null);
    setFieldErrors({});
    open(true);
  }

  return (
    <div>
      <LifecycleHeading as="h3" title="Onboarding" note="Fehlende Konfiguration gilt nicht als erledigt.">
        {canManage ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={mutationDisabled}
            onClick={() => openDialog(currentPlan ? setRequirementOpen : setPlanOpen)}
          >
            <Plus className="size-4" /> {currentPlan ? 'Anforderung' : 'Plan anlegen'}
          </Button>
        ) : null}
      </LifecycleHeading>
      {!currentPlan ? (
        <EmptyState
          size="compact"
          title="Noch kein Einarbeitungsplan."
          reason="Ohne Plan gibt es für diese Person keine Anforderungen."
          nextStep={canManage ? 'Richte ihn über „Plan anlegen“ ein.' : 'Den Plan legt das Büro an.'}
        />
      ) : incompleteRequirements.length === 0 ? (
        <EmptyState
          size="compact"
          title="Keine offenen Anforderungen."
          reason="Jede Anforderung dieses Plans ist erfüllt."
          done
        />
      ) : (
        <ul className="divide-y">
          {incompleteRequirements.map((requirement) => (
            <PersonnelLifecycleRequirementRow
              key={requirement.id}
              requirement={requirement}
              lifecycle={lifecycle}
              requirements={requirements}
              canManage={canManage}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

const RESOLUTIONS = [
  { state: 'fulfilled', label: 'Erledigen' },
  { state: 'waived', label: 'Erlassen' },
  { state: 'cancelled', label: 'Abbrechen' },
] as const;

type PersonnelLifecycleRequirementRowProps = {
  requirement: PersonnelLifecycleView['plans'][number]['requirements'][number];
  lifecycle: PersonnelLifecycleController;
  requirements: PersonnelLifecycleRequirements;
  canManage: boolean;
};

function PersonnelLifecycleRequirementRow({
  requirement,
  lifecycle,
  requirements,
  canManage,
}: PersonnelLifecycleRequirementRowProps) {
  const { mutationDisabled, rowBusy } = lifecycle;
  const { resolveRequirement } = requirements;

  const disabled = mutationDisabled || rowBusy.isBusy(requirement.id);
  const details = [
    requirement.isRequired ? 'Erforderlich' : 'Optional',
    requirement.blocksAccess ? 'blockiert Aktivierung' : null,
    requirement.dueDate ? `fällig ${formatLifecycleDate(requirement.dueDate)}` : null,
  ];

  return (
    <LifecycleRow
      title={requirement.title}
      details={details.filter(Boolean).join(' · ')}
      state={
        <StatusPill domain="requirement" state={requirement.state}>
          {REQUIREMENT_STATE_LABELS[requirement.state]}
        </StatusPill>
      }
    >
      {canManage ? (
        <LifecycleRowActions>
          {RESOLUTIONS.map(({ state, label }) => (
            <Button
              key={state}
              size="sm"
              variant="ghost"
              onClick={() => void resolveRequirement(requirement, state)}
              disabled={disabled}
            >
              {label}
            </Button>
          ))}
          <InlinePending active={rowBusy.isBusy(requirement.id)} label="Anforderung wird aktualisiert" />
        </LifecycleRowActions>
      ) : null}
    </LifecycleRow>
  );
}
