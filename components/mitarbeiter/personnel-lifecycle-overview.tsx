'use client';

import { FileDown, UserRoundCheck } from 'lucide-react';

import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { InlinePending } from '@/components/ui/inline-pending';
import { SectionError } from '@/components/ui/section-error';
import { ACCESS_STATE_LABELS, EMPLOYMENT_LIFECYCLE_LABELS } from '@/lib/personnel/lifecycle';
import type { PersonnelLifecycleView } from '@/lib/personnel/lifecycle-actions';

import { formatLifecycleDate } from './personnel-lifecycle-dates';
import { PersonnelLifecycleOpenWork } from './personnel-lifecycle-handover';
import type { PersonnelLifecycleTransitions } from './use-personnel-lifecycle-transitions';
import type { PersonnelLifecycleController } from './use-personnel-lifecycle-view';
import { SectionTitle } from '@/components/shared/section-title';

type PersonnelLifecycleHeaderProps = {
  lifecycle: PersonnelLifecycleController;
  canAdministerAccess: boolean;
};

export function PersonnelLifecycleHeader({ lifecycle, canAdministerAccess }: PersonnelLifecycleHeaderProps) {
  const { view, isPending, downloadManifest } = lifecycle;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle as="h2" id="personnel-lifecycle-title" icon={<UserRoundCheck className="size-4" />}>
            Personalprozess
          </SectionTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Zugang, Onboarding und Übergänge bleiben getrennt und nachvollziehbar.
          </p>
        </div>
        {isPending ? <Spinner className="text-muted-foreground" label="Änderung wird gespeichert" /> : null}
        {canAdministerAccess ? (
          <Button size="sm" variant="outline" onClick={() => void downloadManifest()} disabled={isPending}>
            <FileDown className="size-4" /> Arbeitsstand exportieren
          </Button>
        ) : null}
      </div>

      <InlinePending active={view.isRefreshing} label="Personalprozess wird aktualisiert" />
      {view.isStale ? (
        <SectionError title="Der Personalprozess konnte nicht aktualisiert werden" onRetry={view.replace}>
          Der zuletzt geladene Stand bleibt sichtbar.
        </SectionError>
      ) : null}
    </>
  );
}

function personnelEmploymentStatusText(employment: PersonnelLifecycleView['employment']): string {
  return employment.scheduledState
    ? `${EMPLOYMENT_LIFECYCLE_LABELS[employment.scheduledState]} ab ${formatLifecycleDate(employment.scheduledFor)}`
    : employment.state
      ? `Wirksam seit ${formatLifecycleDate(employment.effectiveOn)}`
      : 'Eintritts- und Austrittsdaten bleiben bis zum ersten kontrollierten Übergang maßgeblich.';
}

/** The employment state, and for Admin the action that records a transition. */
function EmploymentStatusCard({
  lifecycle,
  canAdministerAccess,
  onOpen,
}: {
  lifecycle: PersonnelLifecycleController;
  canAdministerAccess: boolean;
  onOpen: () => void;
}) {
  const { data, mutationDisabled, setError, setFieldErrors } = lifecycle;
  return (
    <div className="rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">Beschäftigung</span>
        <StatusPill domain="employmentLifecycle" state={data.employment.state ?? 'not_set_up'}>
          {data.employment.state ? EMPLOYMENT_LIFECYCLE_LABELS[data.employment.state] : 'Nicht eingerichtet'}
        </StatusPill>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{personnelEmploymentStatusText(data.employment)}</p>
      {canAdministerAccess ? (
        <Button
          className="mt-3"
          size="sm"
          variant="outline"
          disabled={mutationDisabled}
          onClick={() => {
            setError(null);
            setFieldErrors({});
            onOpen();
          }}
        >
          Übergang erfassen
        </Button>
      ) : null}
    </div>
  );
}

type PersonnelLifecycleStatusCardsProps = {
  lifecycle: PersonnelLifecycleController;
  transitions: PersonnelLifecycleTransitions;
  canAdministerAccess: boolean;
  canManage: boolean;
};

export function PersonnelLifecycleStatusCards({
  lifecycle,
  transitions,
  canAdministerAccess,
  canManage,
}: PersonnelLifecycleStatusCardsProps) {
  const { data, mutationDisabled, setError, setFieldErrors } = lifecycle;
  const { setAccessOpen, setEmploymentOpen } = transitions;
  // Every other person has a step that fits (lib/personnel/lifecycle-steps.ts).
  const loginDeleted = data.steps.access.length === 0;

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-md border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">Organisationszugang</span>
            <StatusPill domain="organizationAccess" state={data.access.state}>
              {ACCESS_STATE_LABELS[data.access.state]}
            </StatusPill>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {loginDeleted
              ? 'Die Person hat ihr WerkFlow-Konto gelöscht. Ihr Zugang lässt sich nicht mehr öffnen.'
              : data.access.scheduledState
                ? `${ACCESS_STATE_LABELS[data.access.scheduledState]} ab ${formatLifecycleDate(data.access.scheduledFor)}`
                : data.access.storedState === null
                  ? 'Noch keine kontrollierte Zugangsregel. Bestehender Mitgliedszugang bleibt unverändert.'
                  : `Wirksam seit ${formatLifecycleDate(data.access.effectiveAt)}`}
          </p>
          {canAdministerAccess && !loginDeleted ? (
            <Button
              className="mt-3"
              size="sm"
              variant="outline"
              disabled={mutationDisabled}
              onClick={() => {
                setError(null);
                setFieldErrors({});
                setAccessOpen(true);
              }}
            >
              Zugang steuern
            </Button>
          ) : null}
        </div>

        <EmploymentStatusCard
          lifecycle={lifecycle}
          canAdministerAccess={canAdministerAccess}
          onOpen={() => setEmploymentOpen(true)}
        />
      </div>

      <PersonnelLifecycleOpenWork
        data={data}
        canManage={canManage}
        disabled={mutationDisabled}
        onHandover={() => transitions.openHandover()}
      />
    </>
  );
}
