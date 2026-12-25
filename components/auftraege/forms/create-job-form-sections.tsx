'use client';

import { useRef } from 'react';
import { HardHat } from 'lucide-react';
import { FormPair, FormTextAction } from '@/components/shared/form-body';
import { RadioGroup } from '@/components/ui/radio-group';
import { DatePicker } from '@/components/ui/date-picker';
import { DurationHoursInput } from '@/components/ui/duration-hours-input';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { SectionError } from '@/components/ui/section-error';
import { Textarea } from '@/components/ui/textarea';
import { TimeInput } from '@/components/ui/time-input';
import { WorkTemplatePicker } from '@/components/arbeitsvorlagen/work-template-picker';
import { formatSiteAddress } from '@/lib/clients/types';
import { toLocalDateString } from '@/lib/utils';
import { ClientSelectWithCreate } from '../shared/client-select-with-create';
import { EmployeeMultiSelect, type OrgMemberOption } from '../shared/employee-multi-select';
import { SiteContactFields } from '../shared/site-contact-fields';
import { JOB_PRIORITY_OPTIONS } from './job-form-options';
import { JobSourceNumberField } from './job-source-number-field';
import type { CreateJobForm } from './use-create-job-form';
import type { useCreateJobPlanning } from './use-create-job-planning';

/** Number, title, description and work template. */
export function CreateJobBasicsFields({ form }: { form: CreateJobForm }) {
  return (
    <>
      <FormPair>
        <Field
          density="form"
          label="Auftragsnummer"
          htmlFor="job-number"
          required
          error={form.showJobNumberError ? form.jobNumberError : null}
        >
          <Input
            placeholder="z. B. AUF-2026-001"
            value={form.jobNumber}
            onChange={(e) => {
              form.setJobNumber(e.target.value);
              if (form.jobNumberError) form.setJobNumberError(null);
            }}
            disabled={form.formDisabled}
          />
        </Field>

        <JobSourceNumberField
          density="form"
          id="job-source-number"
          value={form.sourceNumber}
          onChange={form.setSourceNumber}
          disabled={form.formDisabled}
        />
      </FormPair>
      <Field
        density="form"
        label="Titel"
        htmlFor="job-title"
        error={form.showContentError ? form.contentError : null}
      >
        <Input
          placeholder="Was ist zu tun?"
          value={form.title}
          onChange={(e) => {
            form.setTitle(e.target.value);
            if (form.contentError && e.target.value.trim()) form.setContentError(null);
          }}
          disabled={form.formDisabled}
        />
      </Field>

      <Field density="form" label="Beschreibung" htmlFor="job-description">
        <Textarea
          placeholder="Optionale Beschreibung des Auftrags…"
          value={form.description}
          onChange={(e) => {
            form.setDescription(e.target.value);
            if (form.contentError && e.target.value.trim()) form.setContentError(null);
          }}
          disabled={form.formDisabled}
        />
      </Field>

      <FormPair>
        <WorkTemplatePicker
          density="form"
          targetType="job"
          value={form.templateVersionId}
          onChange={form.setTemplateVersionId}
          disabled={form.formDisabled}
        />
        <Field density="form" label="Priorität" htmlFor="job-priority">
          <RadioGroup
            options={JOB_PRIORITY_OPTIONS}
            value={form.priority}
            onChange={form.setPriority}
            disabled={form.formDisabled}
          />
        </Field>
      </FormPair>
    </>
  );
}

type CreateJobAssignmentFieldsProps = {
  form: CreateJobForm;
  readOnlyProject: boolean | undefined;
};

/** Customer, site, contact, address and the project that can supply their defaults. */
export function CreateJobAssignmentFields({ form, readOnlyProject }: CreateJobAssignmentFieldsProps) {
  return (
    <>
      <SiteContactFields
        density="form"
        pairs={{
          customer: (
            <Field density="form" label="Kunde" htmlFor="job-client">
              <ClientSelectWithCreate
                showIcon
                selectedClient={form.selectedClient}
                onValueChange={form.handleClientChange}
                value={form.clientId}
                disabled={form.projectSelectionDisabled}
                readOnly={form.isClientLocked}
                readOnlyLabel={form.lockedClientLabel}
              />
            </Field>
          ),
          address: (
            <Field density="form" label="Ort" htmlFor="job-location">
              <Input
                placeholder="Adresse oder Ort"
                value={form.location}
                onChange={(e) => form.setLocation(e.target.value)}
                disabled={form.formDisabled}
              />
            </Field>
          ),
        }}
        clientId={form.clientId}
        siteId={form.siteId}
        contactId={form.contactId}
        onSiteChange={(nextSiteId, site) => {
          form.setSiteId(nextSiteId);
          // The site's current address becomes the job's recorded Ort;
          // it stays a text snapshot afterwards.
          if (site) {
            const address = formatSiteAddress(site);
            if (address) form.setLocation(address);
          }
        }}
        onContactChange={form.setContactId}
        disabled={form.siteContactDisabled}
        idPrefix="job"
        offerSiteCreation
      />
      <Field density="form" label="Projekt" htmlFor="job-project">
        <SearchableSelect
          options={form.projectSearch.options}
          onSearchChange={form.projectSearch.onSearchChange}
          loading={form.projectSearch.loading}
          loadFailure={form.projectSearch.loadFailure}
          onLoadMore={form.projectSearch.onLoadMore}
          value={form.projectId}
          onChange={form.handleProjectChange}
          placeholder="Kein Projekt"
          searchPlaceholder="Projekt suchen…"
          emptyMessage="Kein Projekt gefunden"
          disabled={form.formDisabled}
          allowNone
          noneLabel="Kein Projekt"
          readOnly={readOnlyProject}
        />
        {form.projectDefaultsFailure && <SectionError failure={form.projectDefaultsFailure} />}
      </Field>
    </>
  );
}

type PlanningForm = ReturnType<typeof useCreateJobPlanning> &
  Pick<CreateJobForm, 'formDisabled' | 'projectSelectionDisabled' | 'setAssignmentTeamSourceId'>;

type CreateJobPlanningFieldsProps = {
  form: PlanningForm;
  members: OrgMemberOption[];
  onTeamExpansionPendingChange: (pending: boolean) => void;
};

/** Date, time and estimated duration of the "Planung" group. */
function CreateJobScheduleFields({ form }: { form: PlanningForm }) {
  const {
    plannedDate,
    setPlannedDate,
    plannedTime,
    setPlannedTime,
    estimatedHours,
    setEstimatedHours,
    formDisabled,
  } = form;

  return (
    <>
      <FormPair>
        <Field density="form" label="Geplantes Datum" htmlFor="job-date">
          <DatePicker value={plannedDate} onChange={setPlannedDate} disabled={formDisabled} />
        </Field>

        <Field density="form" label="Geplante Uhrzeit" htmlFor="job-time">
          <TimeInput value={plannedTime} onChange={setPlannedTime} disabled={formDisabled} />
        </Field>
      </FormPair>
      <FormPair>
        <Field density="form" label="Geschätzte Dauer" htmlFor="job-duration">
          <DurationHoursInput
            id="job-duration"
            placeholder="z. B. 2,5"
            value={estimatedHours}
            onChange={setEstimatedHours}
            disabled={formDisabled}
          />
        </Field>
        <CreateJobPlannedWorkingField form={form} />
      </FormPair>
    </>
  );
}

/** The planned working effort, prefilled from duration × assignees until edited. */
function CreateJobPlannedWorkingField({ form }: { form: PlanningForm }) {
  const {
    plannedWorkingHours,
    setPlannedWorkingHours,
    plannedWorkingTouched,
    setPlannedWorkingTouched,
    formDisabled,
  } = form;
  const effort = useRef<HTMLInputElement>(null);

  return (
    <Field
      density="form"
      label="Geplanter Arbeitsaufwand"
      htmlFor="job-planned-working"
      description={
        !plannedWorkingTouched ? (
          'Wird automatisch aus geschätzter Dauer × Mitarbeiter vorbelegt.'
        ) : (
          <>
            Manuell angepasst. Weitere Änderungen an Dauer oder Mitarbeitern überschreiben diesen Wert nicht.
            <FormTextAction
              disabled={formDisabled}
              onClick={(event) => {
                setPlannedWorkingTouched(false);
                // The button leaves with its sentence. A key press keeps its place in the field; a tap opens no keyboard.
                if (event.detail === 0) effort.current?.focus();
              }}
            >
              Wieder automatisch berechnen
            </FormTextAction>
          </>
        )
      }
    >
      <DurationHoursInput
        ref={effort}
        id="job-planned-working"
        placeholder="z. B. 5"
        value={plannedWorkingHours}
        onChange={(value) => {
          setPlannedWorkingTouched(true);
          setPlannedWorkingHours(value);
        }}
        disabled={formDisabled}
      />
    </Field>
  );
}

/** Planning and the people assigned to this job. */
export function CreateJobPlanningFields({
  form,
  members,
  onTeamExpansionPendingChange,
}: CreateJobPlanningFieldsProps) {
  const {
    plannedDate,
    selectedEmployees,
    setSelectedEmployees,
    setAssignmentTeamSourceId,
    projectSelectionDisabled,
  } = form;
  return (
    <>
      <CreateJobScheduleFields form={form} />
      <Field
        density="form"
        label="Mitarbeiter"
        description="Wer die Arbeit übernimmt"
        htmlFor="job-employees"
      >
        <EmployeeMultiSelect
          icon={HardHat}
          members={members}
          selectedIds={selectedEmployees}
          onSelectionChange={setSelectedEmployees}
          assessedForDate={plannedDate ? toLocalDateString(plannedDate) : null}
          onTeamApplied={setAssignmentTeamSourceId}
          onTeamExpansionPendingChange={onTeamExpansionPendingChange}
          disabled={projectSelectionDisabled}
        />
      </Field>
    </>
  );
}
