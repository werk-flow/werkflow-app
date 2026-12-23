'use client';

import { UserRound } from 'lucide-react';
import { FormPair } from '@/components/shared/form-layout';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import { JobMultiSelect } from '../shared/job-multi-select';
import { ClientSelectWithCreate, type ClientSelectItem } from '../shared/client-select-with-create';
import { SiteContactFields } from '../shared/site-contact-fields';
import { WorkTemplatePicker } from '@/components/arbeitsvorlagen/work-template-picker';
import type { CreateProjectForm } from './use-create-project-form';

type CreateProjectFormFieldsProps = {
  form: CreateProjectForm;
  defaultClient: ClientSelectItem | undefined;
  readOnlyClient: boolean | undefined;
};

/** Number, title, description and work template. */
export function CreateProjectBasicsFields({ form }: { form: CreateProjectForm }) {
  const {
    name,
    setName,
    description,
    setDescription,
    projectNumber,
    setProjectNumber,
    templateVersionId,
    setTemplateVersionId,
    contentError,
    setContentError,
    showContentError,
    projectNumberError,
    setProjectNumberError,
    showProjectNumberError,
    formDisabled,
  } = form;

  return (
    <>
      <Field
        density="form"
        label="Projektnummer"
        htmlFor="create-project-number"
        required
        error={showProjectNumberError ? projectNumberError : null}
      >
        <Input
          placeholder="z.B. P-2026-001"
          value={projectNumber}
          onChange={(e) => {
            setProjectNumber(e.target.value);
            if (projectNumberError) setProjectNumberError(null);
          }}
          disabled={formDisabled}
        />
      </Field>

      <Field density="form" label="Titel" htmlFor="create-project-name">
        <Input
          placeholder="z.B. Sanierung Hauptgebäude"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (contentError && e.target.value.trim()) setContentError(null);
          }}
          disabled={formDisabled}
          aria-invalid={showContentError ? true : undefined}
        />
      </Field>

      <Field
        density="form"
        label="Beschreibung"
        htmlFor="create-project-description"
        error={showContentError ? contentError : null}
      >
        <Textarea
          placeholder="Optionale Beschreibung des Projekts…"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            if (contentError && e.target.value.trim()) setContentError(null);
          }}
          disabled={formDisabled}
        />
      </Field>

      <WorkTemplatePicker
        density="form"
        targetType="project"
        value={templateVersionId}
        onChange={setTemplateVersionId}
        disabled={formDisabled}
      />
    </>
  );
}

/** The "Planung" group: planned start and end, and the jobs to link. */
export function CreateProjectPlanningFields({ form }: { form: CreateProjectForm }) {
  const {
    plannedStartDate,
    setPlannedStartDate,
    plannedEndDate,
    setPlannedEndDate,
    selectedJobIds,
    setSelectedJobIds,
    jobSearch,
    formDisabled,
  } = form;

  return (
    <>
      <FormPair>
        <Field density="form" label="Geplanter Beginn" htmlFor="create-project-start-date">
          <DatePicker
            value={plannedStartDate}
            onChange={setPlannedStartDate}
            placeholder="Startdatum wählen"
            disabled={formDisabled}
          />
        </Field>

        <Field density="form" label="Geplantes Ende" htmlFor="create-project-end-date">
          <DatePicker
            value={plannedEndDate}
            onChange={setPlannedEndDate}
            placeholder="Enddatum wählen"
            disabled={formDisabled}
          />
        </Field>
      </FormPair>
      <Field density="form" label="Aufträge zuweisen" htmlFor="create-project-jobs">
        <JobMultiSelect
          search={jobSearch}
          selectedIds={selectedJobIds}
          onSelectionChange={setSelectedJobIds}
          disabled={formDisabled}
        />
      </Field>
    </>
  );
}

export function CreateProjectFormFields({
  form,
  defaultClient,
  readOnlyClient,
}: CreateProjectFormFieldsProps) {
  const {
    clientId,
    handleClientChange,
    readOnlyClientLabel,
    siteId,
    setSiteId,
    contactId,
    setContactId,
    formDisabled,
  } = form;

  return (
    <>
      <Field density="form" label="Kunde" htmlFor="create-project-client">
        <ClientSelectWithCreate
          icon={UserRound}
          selectedClient={defaultClient}
          value={clientId}
          onValueChange={handleClientChange}
          disabled={formDisabled}
          readOnly={readOnlyClient}
          readOnlyLabel={readOnlyClientLabel}
        />
      </Field>

      <SiteContactFields
        density="form"
        clientId={clientId}
        siteId={siteId}
        contactId={contactId}
        onSiteChange={(nextSiteId) => setSiteId(nextSiteId)}
        onContactChange={setContactId}
        disabled={formDisabled}
        idPrefix="create-project"
      />
    </>
  );
}
