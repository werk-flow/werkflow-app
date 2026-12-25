'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type { PersonnelLifecycleView } from '@/lib/personnel/lifecycle-actions';
import { openWorkCounts, visitsFrom, type OpenWorkJob } from '@/lib/personnel/open-work';
import { formatGermanDate, toLocalDateString } from '@/lib/utils';

import { clearFieldErrors, lifecycleForm, retryWhileStale } from './personnel-lifecycle-form';
import type { PersonnelLifecycleHandover } from './use-personnel-lifecycle-handover';
import type { PersonnelLifecycleController } from './use-personnel-lifecycle-view';

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** „32 offene Aufträge, davon 2 im Parkplatz“: the count the member page's job list splits the same way. */
function openWorkSummary(openWork: readonly OpenWorkJob[]): string {
  const { total, parked } = openWorkCounts(openWork);
  const jobs = plural(total, 'offener Auftrag', 'offene Aufträge');
  return parked > 0 ? `${jobs}, davon ${parked} im Parkplatz` : jobs;
}

type OpenWorkCardProps = {
  data: PersonnelLifecycleView;
  canManage: boolean;
  disabled: boolean;
  onHandover: () => void;
};

/** The person's open work and unreplaced responsibilities, with the way to hand the work over. */
export function PersonnelLifecycleOpenWork({ data, canManage, disabled, onHandover }: OpenWorkCardProps) {
  const { openWork, strandedResponsibilities } = data.transitionInventory;
  // Hidden while empty: a warning; the person leaves no work open.
  if (openWork.length === 0 && strandedResponsibilities.length === 0) return null;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-warning-line bg-warning-soft p-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium">Offene Arbeit</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {[
            openWork.length > 0 ? `${openWorkSummary(openWork)}.` : null,
            strandedResponsibilities.length > 0
              ? `${plural(strandedResponsibilities.length, 'Verantwortung', 'Verantwortungen')} ohne Vertretung.`
              : null,
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      </div>
      {canManage && openWork.length > 0 ? (
        <Button size="sm" variant="outline" disabled={disabled} onClick={onHandover}>
          Arbeit übergeben
        </Button>
      ) : null}
    </div>
  );
}

/**
 * What a transition that takes the person away leaves open, in the
 * transition's dialog: the open jobs and the planners' task they become.
 */
export function PersonnelLifecycleOpenWorkNote({
  openWork,
  disabled,
  onHandover,
}: {
  openWork: readonly OpenWorkJob[];
  disabled: boolean;
  onHandover: () => void;
}) {
  // Hidden while empty: a warning; the person leaves no work open.
  if (openWork.length === 0) return null;
  return (
    <div className="space-y-2 rounded-md border border-warning-line bg-warning-soft p-3 text-sm">
      <p className="font-medium">{openWorkSummary(openWork)}</p>
      <p className="text-xs text-muted-foreground">
        Was du nicht übergibst, bleibt zugewiesen. Einsätze nach dem Austrittsdatum erscheinen in den Aufgaben
        als „Einsatz umplanen“.
      </p>
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onHandover}>
        Arbeit übergeben
      </Button>
    </div>
  );
}

/** Where the job stands from the handover date: the visits that move, and those that stay. */
function jobSituation(job: OpenWorkJob, handoverFrom: string | null): string {
  if (job.parked) return 'Im Parkplatz';
  if (job.visits.length === 0) return 'Ohne Termin';
  const moving = handoverFrom ? visitsFrom(job, handoverFrom) : job.visits;
  const staying = job.visits.length - moving.length;
  const next = moving[0];
  const parts = [
    next
      ? `${plural(moving.length, 'Einsatz', 'Einsätze')}, nächster am ${formatGermanDate(next.date)}${next.time ? `, ${next.time} Uhr` : ''}`
      : `Kein Einsatz ab dem ${formatGermanDate(handoverFrom ?? '')}`,
  ];
  if (staying > 0 && handoverFrom) {
    parts.push(`${plural(staying, 'Einsatz', 'Einsätze')} davor bleiben`);
  }
  return parts.join(' · ');
}

type HandoverDialogProps = {
  lifecycle: PersonnelLifecycleController;
  handover: PersonnelLifecycleHandover;
};

/** The pickers' choices: never the leaver; work without a visit stays on a team, which needs a login. */
function handoverChoices(lifecycle: PersonnelLifecycleController, handover: PersonnelLifecycleHandover) {
  const { data } = lifecycle;
  const { handoverFrom, people } = handover;
  const handoverDate = handoverFrom ? toLocalDateString(handoverFrom) : null;
  const choices = people.select.options.filter((option) => option.value !== data.employeeRecordId);
  return {
    handoverDate,
    choices,
    loginChoices: choices.filter((option) => option.userId !== null),
    needsLogin: (job: OpenWorkJob): boolean => !handoverDate || visitsFrom(job, handoverDate).length === 0,
    pickerProps: { ...people.select, searchPlaceholder: 'Person suchen …', placeholder: 'Offen lassen' },
  };
}

/** The handover date and the one person who takes every job. */
function HandoverDefaults({ lifecycle, handover }: HandoverDialogProps) {
  const { data, isPending, fieldErrors, setError } = lifecycle;
  const { handoverFrom, setHandoverFrom, targets, setAllTargets } = handover;
  const { choices, loginChoices, needsLogin, pickerProps } = handoverChoices(lifecycle, handover);
  const openWork = data.transitionInventory.openWork;
  const chosen = new Set(openWork.map((job) => targets[job.jobId] ?? ''));
  return (
    <FormPair>
      <Field
        density="form"
        label="Übergabe ab"
        htmlFor="handover-from"
        required
        error={fieldErrors['handover-from']}
      >
        <DatePicker
          value={handoverFrom}
          onChange={(date) => {
            setError(null);
            clearFieldErrors(lifecycle, 'handover-from');
            setHandoverFrom(date);
          }}
          disabled={isPending}
        />
      </Field>
      <Field density="form" label="Alle an …" htmlFor="handover-all" error={fieldErrors['handover-all']}>
        <SearchableSelect
          {...pickerProps}
          id="handover-all"
          placeholder="Person wählen"
          options={choices}
          value={chosen.size === 1 ? [...chosen].join('') : ''}
          onChange={(targetId) => {
            setError(null);
            clearFieldErrors(lifecycle, 'handover-all');
            const takesTeamOnlyWork = loginChoices.some((choice) => choice.value === targetId);
            setAllTargets(
              targetId,
              openWork.flatMap((job) => (takesTeamOnlyWork || !needsLogin(job) ? [job.jobId] : [])),
            );
          }}
          disabled={isPending}
        />
      </Field>
    </FormPair>
  );
}

/** One row per open job: where it stands from the handover date, and who takes it. */
function HandoverJobList({ lifecycle, handover }: HandoverDialogProps) {
  const { data, isPending, setError } = lifecycle;
  const { targets, setTarget } = handover;
  const { handoverDate, choices, loginChoices, needsLogin, pickerProps } = handoverChoices(
    lifecycle,
    handover,
  );
  return (
    <ul className="divide-y" aria-label="Offene Aufträge">
      {data.transitionInventory.openWork.map((job) => (
        <li key={job.jobId} className="grid gap-2 py-3 sm:gap-x-6 md:grid-cols-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold wrap-anywhere">{job.label}</p>
            <p className="text-xs text-muted-foreground">{jobSituation(job, handoverDate)}</p>
          </div>
          <Field
            density="form"
            label={`Wer übernimmt ${job.label}`}
            htmlFor={`handover-job-${job.jobId}`}
            hideLabel
          >
            <SearchableSelect
              {...pickerProps}
              options={needsLogin(job) ? loginChoices : choices}
              allowNone
              noneLabel="Offen lassen"
              value={targets[job.jobId] ?? ''}
              onChange={(targetId) => {
                setError(null);
                if (targetId) clearFieldErrors(lifecycle, 'handover-all');
                setTarget(job.jobId, targetId);
              }}
              disabled={isPending}
            />
          </Field>
        </li>
      ))}
    </ul>
  );
}

export function PersonnelLifecycleHandoverDialog({ lifecycle, handover }: HandoverDialogProps) {
  return (
    <>
      <DialogLayout
        open={handover.open}
        onOpenChange={handover.setOpen}
        size="xl"
        title="Offene Arbeit übergeben"
        description="Wähle pro Auftrag, wer übernimmt. Die Person kommt ins Auftragsteam und übernimmt die Einsätze ab dem Übergabedatum."
        state={{
          kind: 'form',
          ...retryWhileStale(lifecycle),
          form: lifecycleForm(lifecycle, {
            fields: (
              <>
                <HandoverDefaults lifecycle={lifecycle} handover={handover} />
                <HandoverJobList lifecycle={lifecycle} handover={handover} />
                <p className="text-xs text-muted-foreground">
                  Aufträge ohne Auswahl bleiben, wie sie sind. Einsätze nach dem Austrittsdatum erscheinen
                  dann in den Aufgaben als „Einsatz umplanen“.
                </p>
              </>
            ),
            submit: { label: 'Übergeben' },
            onSubmit: handover.submit,
          }),
        }}
      />
      {handover.warningDialog}
    </>
  );
}
