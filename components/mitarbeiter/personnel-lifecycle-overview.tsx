'use client';

import type { ReactElement, ReactNode } from 'react';
import { FileDown, UserRoundCheck } from 'lucide-react';

import { SectionTitle } from '@/components/shared/section-title';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { SectionError } from '@/components/ui/section-error';
import { Spinner } from '@/components/ui/spinner';
import { ACCESS_STATE_LABELS, EMPLOYMENT_LIFECYCLE_LABELS } from '@/lib/personnel/lifecycle';
import type { PersonnelLifecycleView } from '@/lib/personnel/lifecycle-actions';

import { formatLifecycleDate } from './personnel-lifecycle-dates';
import { PersonnelLifecycleOpenWork } from './personnel-lifecycle-handover';
import type { PersonnelLifecycleTransitions } from './use-personnel-lifecycle-transitions';
import type { PersonnelLifecycleController } from './use-personnel-lifecycle-view';

type LifecycleHeadingProps = {
  as: 'h2' | 'h3';
  id?: string;
  icon?: ReactElement;
  title: string;
  note?: string;
  children?: ReactNode;
};

/** The title of the process or of one of its lists, with its action at the end and its note below. */
export function LifecycleHeading({ title, note, children, ...heading }: LifecycleHeadingProps) {
  return (
    <div className="mb-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle {...heading} className="text-foreground">
          {title}
        </SectionTitle>
        <div className="flex items-center gap-2">{children}</div>
      </div>
      {note ? <p className="mt-1 text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

type LifecycleRowProps = { title: string; state?: ReactNode; details: string; children?: ReactNode };

/** One divided row: the title in full with its state, the details, and its actions, below the words in a narrow section. */
export function LifecycleRow({ title, state, details, children }: LifecycleRowProps) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 text-sm font-semibold wrap-anywhere">{title}</span>
          {state}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">{details}</p>
      </div>
      {children ? <div className="@max-xl:w-full">{children}</div> : null}
    </li>
  );
}

/** A row's text actions, moved out by their own padding so their words meet the row's edges. */
export function LifecycleRowActions({ children }: { children: ReactNode }) {
  return <div className="-mx-4 flex flex-wrap items-center gap-1 px-1.5">{children}</div>;
}

type PersonnelLifecycleHeaderProps = {
  lifecycle: PersonnelLifecycleController;
  canAdministerAccess: boolean;
};

function PersonnelLifecycleHeader({ lifecycle, canAdministerAccess }: PersonnelLifecycleHeaderProps) {
  const { view, isPending, downloadManifest } = lifecycle;

  return (
    <>
      <LifecycleHeading
        as="h2"
        id="personnel-lifecycle-title"
        icon={<UserRoundCheck className="size-4" />}
        title="Personalprozess"
      >
        {isPending ? <Spinner className="text-muted-foreground" label="Änderung wird gespeichert" /> : null}
        {canAdministerAccess ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label="Arbeitsstand exportieren"
            onClick={() => void downloadManifest()}
            disabled={isPending}
          >
            <FileDown className="size-4" />
            <span className="hidden sm:inline">Arbeitsstand exportieren</span>
            <span className="sm:hidden">Exportieren</span>
          </Button>
        ) : null}
      </LifecycleHeading>

      <InlinePending active={view.isRefreshing} label="Personalprozess wird aktualisiert" />
      {view.isStale ? (
        <SectionError title="Der Personalprozess konnte nicht aktualisiert werden" onRetry={view.replace}>
          Der zuletzt geladene Stand bleibt sichtbar.
        </SectionError>
      ) : null}
    </>
  );
}

function employmentDetails(employment: PersonnelLifecycleView['employment']): string {
  if (employment.scheduledState)
    return `${EMPLOYMENT_LIFECYCLE_LABELS[employment.scheduledState]} ab ${formatLifecycleDate(employment.scheduledFor)}`;
  if (employment.state) return `Wirksam seit ${formatLifecycleDate(employment.effectiveOn)}`;
  return 'Eintritts- und Austrittsdaten bleiben bis zum ersten kontrollierten Übergang maßgeblich.';
}

function accessDetails(access: PersonnelLifecycleView['access']): string {
  if (access.scheduledState)
    return `${ACCESS_STATE_LABELS[access.scheduledState]} ab ${formatLifecycleDate(access.scheduledFor)}`;
  if (access.storedState === null)
    return 'Noch keine kontrollierte Zugangsregel. Bestehender Mitgliedszugang bleibt unverändert.';
  return `Wirksam seit ${formatLifecycleDate(access.effectiveAt)}`;
}

/** Admin's way into a transition dialog, which starts without the last dialog's messages. */
function TransitionButton({
  lifecycle,
  label,
  onOpen,
}: {
  lifecycle: PersonnelLifecycleController;
  label: string;
  onOpen: () => void;
}) {
  const { mutationDisabled, setError, setFieldErrors } = lifecycle;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={mutationDisabled}
      onClick={() => {
        setError(null);
        setFieldErrors({});
        onOpen();
      }}
    >
      {label}
    </Button>
  );
}

type PersonnelLifecycleOverviewProps = {
  lifecycle: PersonnelLifecycleController;
  transitions: PersonnelLifecycleTransitions;
  canAdministerAccess: boolean;
  canManage: boolean;
};

/** The process heading, the access and employment state with Admin's step for each, and the open work. */
export function PersonnelLifecycleOverview({
  lifecycle,
  transitions,
  canAdministerAccess,
  canManage,
}: PersonnelLifecycleOverviewProps) {
  const { data, mutationDisabled } = lifecycle;
  const { access, employment } = data;
  // Every other person has a step that fits (lib/personnel/lifecycle-steps.ts).
  const loginDeleted = data.steps.access.length === 0;

  return (
    <div>
      <PersonnelLifecycleHeader lifecycle={lifecycle} canAdministerAccess={canAdministerAccess} />
      <ul className="divide-y">
        <LifecycleRow
          title="Organisationszugang"
          details={
            loginDeleted
              ? 'Die Person hat ihr WerkFlow-Konto gelöscht. Ihr Zugang lässt sich nicht mehr öffnen.'
              : accessDetails(access)
          }
          state={
            <StatusPill domain="organizationAccess" state={access.state}>
              {ACCESS_STATE_LABELS[access.state]}
            </StatusPill>
          }
        >
          {canAdministerAccess && !loginDeleted ? (
            <TransitionButton
              lifecycle={lifecycle}
              label="Zugang steuern"
              onOpen={() => transitions.setAccessOpen(true)}
            />
          ) : null}
        </LifecycleRow>
        <LifecycleRow
          title="Beschäftigung"
          details={employmentDetails(employment)}
          state={
            <StatusPill domain="employmentLifecycle" state={employment.state ?? 'not_set_up'}>
              {employment.state ? EMPLOYMENT_LIFECYCLE_LABELS[employment.state] : 'Nicht eingerichtet'}
            </StatusPill>
          }
        >
          {canAdministerAccess ? (
            <TransitionButton
              lifecycle={lifecycle}
              label="Übergang erfassen"
              onOpen={() => transitions.setEmploymentOpen(true)}
            />
          ) : null}
        </LifecycleRow>
      </ul>

      <PersonnelLifecycleOpenWork
        data={data}
        canManage={canManage}
        disabled={mutationDisabled}
        onHandover={() => transitions.openHandover()}
      />
    </div>
  );
}
