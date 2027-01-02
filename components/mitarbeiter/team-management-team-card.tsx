'use client';

import { useCallback, useRef, type FormEvent } from 'react';
import { Users, X } from 'lucide-react';
import { BUTTON_WIDTH, Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type { QualificationWorkspace, Team } from '@/lib/qualifications/types';
import { focusOnMount } from '@/lib/ui/focus-on-mount';
import { toLocalDateString, parseIsoLocalDate } from '@/lib/utils';
import { ManagementFormColumn, ManagementRow } from './management-row';
import type { TeamManagementController } from './use-team-management';
import { teamNameFieldId } from './use-team-management-team-edits';
import { useRenewedDateFields } from './use-renewed-date-fields';

type TeamPartProps = {
  team: Team;
  management: TeamManagementController;
};

type TeamMembershipRows = NonNullable<ReturnType<TeamManagementController['activeMembershipsByTeam']['get']>>;

const renameFormId = (teamId: string) => `team-rename-${teamId}`;

function TeamName({
  team,
  isOptimistic,
  management,
  onRename,
}: TeamPartProps & { isOptimistic: boolean; onRename: () => void }) {
  const { editingTeamId, editingTeamName, setEditingTeamName, renameError, anyBusy } = management;
  return (
    <>
      <div className="flex items-center gap-2">
        {editingTeamId === team.id ? (
          <form
            id={renameFormId(team.id)}
            className="max-w-72 flex-1"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!anyBusy) onRename();
            }}
          >
            <Field
              density="form"
              label={`Neuer Name für ${team.name}`}
              hideLabel
              htmlFor={teamNameFieldId(team.id)}
              error={editingTeamName.trim() ? undefined : renameError}
            >
              <Input
                ref={focusOnMount}
                value={editingTeamName}
                onChange={(event) => setEditingTeamName(event.target.value)}
                maxLength={120}
              />
            </Field>
          </form>
        ) : (
          <p className="text-sm font-semibold">{team.name}</p>
        )}
        <InlinePending active={isOptimistic} label="Teamname wird gespeichert" />
      </div>
      {team.description && <p className="text-xs text-muted-foreground">{team.description}</p>}
    </>
  );
}

function TeamActions({
  team,
  management,
  renameButtonRef,
  onCancelRename,
}: TeamPartProps & {
  renameButtonRef: (button: HTMLButtonElement | null) => void;
  onCancelRename: () => void;
}) {
  const { editingTeamId, setEditingTeamId, setEditingTeamName, anyBusy, setTeamToDissolve } = management;
  return (
    <>
      {editingTeamId === team.id ? (
        <>
          <Button type="submit" form={renameFormId(team.id)} variant="ghost" size="sm" disabled={anyBusy}>
            Speichern
          </Button>
          <Button variant="ghost" size="sm" onClick={onCancelRename}>
            Abbrechen
          </Button>
        </>
      ) : (
        <Button
          ref={renameButtonRef}
          variant="ghost"
          size="sm"
          onClick={() => {
            setEditingTeamId(team.id);
            setEditingTeamName(team.name);
          }}
        >
          Umbenennen
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="text-destructive hover:text-destructive"
        disabled={anyBusy}
        onClick={() => setTeamToDissolve(team)}
      >
        Auflösen
      </Button>
    </>
  );
}

function TeamMembers({ team, memberships, management }: TeamPartProps & { memberships: TeamMembershipRows }) {
  const { employeeById, anyBusy, isBusy, handleEndMembership } = management;
  if (memberships.length === 0)
    return (
      <EmptyState
        size="compact"
        title="Keine aktuellen Mitglieder."
        reason="Niemand gehört gerade zu diesem Team."
        nextStep="Wähle unten einen Mitarbeiter und tippe auf „Hinzufügen“."
      />
    );
  return (
    <ul className="flex flex-wrap gap-2" aria-label={`Mitglieder von ${team.name}`}>
      {memberships.map(({ item: membership, isOptimistic }) => {
        const name = employeeById.get(membership.employeeRecordId)?.displayName;
        return (
          <li
            key={membership.id}
            data-testid="team-member-row"
            className="flex max-w-full items-center gap-1 rounded-md bg-muted pl-3 text-sm"
          >
            <span className="min-w-0 py-1 wrap-anywhere">{name ?? 'Unbekannt'}</span>
            <InlinePending
              active={isOptimistic || isBusy(`end:${membership.id}`)}
              label="Teamzugehörigkeit wird gespeichert"
            />
            <Button
              variant="ghost"
              size="icon"
              label={`${name ?? 'Teammitglied'} zum Tagesende aus ${team.name} entfernen`}
              disabled={anyBusy || isOptimistic}
              onClick={() => handleEndMembership(membership)}
            >
              <X className="size-3.5" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function AddMemberForm({
  team,
  availableEmployees,
  management,
}: TeamPartProps & { availableEmployees: QualificationWorkspace['employees'] }) {
  const {
    anyBusy,
    selectedEmployeeByTeam,
    setSelectedEmployeeByTeam,
    addFieldErrorsByTeam,
    addErrorByTeam,
    handleAddMembership,
  } = management;
  // Each team renews its own date fields, so a save here leaves a date being typed at another team alone.
  const { dateFieldsKey, renewDateFields } = useRenewedDateFields();
  const selected = selectedEmployeeByTeam[team.id] ?? '';
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!anyBusy) void handleAddMembership(team, renewDateFields);
  };
  return (
    <form noValidate onSubmit={submit}>
      {/* One line on a desktop: the person as wide as half a form, then the two dates. */}
      <div className="grid grid-cols-1 gap-4 sm:gap-x-6 md:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0 md:col-span-2">
          <Field
            density="form"
            label="Mitarbeiter"
            htmlFor={`team-${team.id}-member`}
            required
            error={selected ? undefined : addFieldErrorsByTeam[team.id]?.member}
          >
            <SearchableSelect
              ariaLabel={'Mitglied zu ' + team.name + ' hinzufügen'}
              options={availableEmployees.map((employee) => ({
                value: employee.employeeRecordId,
                label: `${employee.displayName}${!employee.userId ? ' (ohne Zugang)' : ''}`,
              }))}
              value={selected}
              onChange={(value) => setSelectedEmployeeByTeam((current) => ({ ...current, [team.id]: value }))}
              placeholder="Mitarbeiter auswählen"
              searchPlaceholder="Mitarbeiter suchen …"
              emptyMessage="Kein Mitarbeiter gefunden"
            />
          </Field>
        </div>
        <MembershipWindowFields team={team} management={management} dateFieldsKey={dateFieldsKey} />
      </div>
      <ErrorText className="mt-4">{addErrorByTeam[team.id]}</ErrorText>
      <div className="mt-4 flex justify-end">
        <Button type="submit" variant="outline" className={BUTTON_WIDTH['form-submit']} disabled={anyBusy}>
          Hinzufügen
        </Button>
      </div>
    </form>
  );
}

/** The membership window of the add form: from today by default, open-ended unless set. */
function MembershipWindowFields({
  team,
  management,
  dateFieldsKey,
}: TeamPartProps & { dateFieldsKey: number }) {
  const { today, membershipWindowByTeam, setMembershipWindowByTeam, addFieldErrorsByTeam } = management;
  const validFrom = membershipWindowByTeam[team.id]?.validFrom ?? today;
  const validUntil = membershipWindowByTeam[team.id]?.validUntil ?? '';
  const change = (next: { validFrom: string } | { validUntil: string }) =>
    setMembershipWindowByTeam((current) => ({
      ...current,
      [team.id]: {
        validFrom: current[team.id]?.validFrom ?? today,
        validUntil: current[team.id]?.validUntil ?? '',
        ...next,
      },
    }));
  return (
    <>
      <Field density="form" label="Gültig ab" htmlFor={`team-${team.id}-valid-from`} required>
        <DatePicker
          key={dateFieldsKey}
          ariaLabel={`Teamzugehörigkeit zu ${team.name} gültig ab`}
          value={parseIsoLocalDate(validFrom)}
          onChange={(date) => change({ validFrom: date ? toLocalDateString(date) : '' })}
        />
      </Field>
      <Field
        density="form"
        label="Gültig bis (optional)"
        htmlFor={`team-${team.id}-valid-until`}
        error={validUntil && validUntil < validFrom ? addFieldErrorsByTeam[team.id]?.validUntil : undefined}
      >
        <DatePicker
          key={dateFieldsKey}
          ariaLabel={`Teamzugehörigkeit zu ${team.name} gültig bis`}
          value={parseIsoLocalDate(validUntil)}
          onChange={(date) => change({ validUntil: date ? toLocalDateString(date) : '' })}
        />
      </Field>
    </>
  );
}

/** A team that is still being created: its name, and no action before the server knows it. */
export function TeamManagementPendingRow({ team }: Pick<TeamPartProps, 'team'>) {
  return (
    <ManagementRow
      unconfirmed
      role="status"
      aria-label="Team wird gespeichert"
      icon={Users}
      title={
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold">{team.name}</p>
          <InlinePending active label="Team wird gespeichert" />
        </div>
      }
    />
  );
}

type TeamManagementTeamRowProps = TeamPartProps & {
  /** The team shows an unconfirmed rename. */
  isOptimistic: boolean;
};

/** One confirmed active team: name and actions, current members, add form. */
export function TeamManagementTeamRow({ team, isOptimistic, management }: TeamManagementTeamRowProps) {
  const { employees, activeMembershipsByTeam, setEditingTeamId, editingTeamName, handleRename } = management;
  const memberships = activeMembershipsByTeam.get(team.id) ?? [];
  const currentRecordIds = new Set(memberships.map((row) => row.item.employeeRecordId));
  const availableEmployees = employees.filter((employee) => !currentRecordIds.has(employee.employeeRecordId));

  // The rename field takes the place of its button, so closing it hands the focus back to the new one.
  const renameClosed = useRef(false);
  const renameButtonRef = useCallback((button: HTMLButtonElement | null) => {
    if (!button || !renameClosed.current) return;
    renameClosed.current = false;
    button.focus();
  }, []);

  return (
    <ManagementRow
      data-testid="team-card"
      data-team-name={team.name}
      icon={Users}
      title={
        <TeamName
          team={team}
          isOptimistic={isOptimistic}
          management={management}
          onRename={() => {
            // A blank name keeps the field open.
            renameClosed.current = editingTeamName.trim() !== '';
            void handleRename(team, editingTeamName);
          }}
        />
      }
      actions={
        <TeamActions
          team={team}
          management={management}
          renameButtonRef={renameButtonRef}
          onCancelRename={() => {
            renameClosed.current = true;
            setEditingTeamId(null);
          }}
        />
      }
    >
      <div className="mt-3 space-y-4">
        <TeamMembers team={team} memberships={memberships} management={management} />
        <ManagementFormColumn>
          <AddMemberForm team={team} availableEmployees={availableEmployees} management={management} />
        </ManagementFormColumn>
      </div>
    </ManagementRow>
  );
}
