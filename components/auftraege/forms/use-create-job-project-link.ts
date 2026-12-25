'use client';

import { useState } from 'react';

import { useClientRead } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import type { JobEntityOption } from '@/lib/jobs/option-types';
import type { ClientSelectItem } from '../shared/client-select-with-create';
import { useJobProjectOptions } from './job-form-options';

type CreateJobProjectLinkOptions = {
  defaultClient: ClientSelectItem | undefined;
  defaultProject: JobEntityOption | undefined;
  readOnlyClient: boolean | undefined;
};

/** Keep the submitted ID even when its label is missing from this read. */
function jobCustomer(
  id: string | null | undefined,
  name: string | null | undefined,
): ClientSelectItem | undefined {
  return id ? { id, name: name || 'Nicht verfügbar' } : undefined;
}

/**
 * Customer, project, site and contact of a new job. Choosing a project adopts
 * its customer and its default site and contact; changing the customer drops
 * what belonged to the previous one.
 */
export function useCreateJobProjectLink({
  defaultClient,
  defaultProject,
  readOnlyClient,
}: CreateJobProjectLinkOptions) {
  const [selectedClient, setSelectedClient] = useState(defaultClient);
  const clientId = selectedClient?.id ?? '';
  const [projectId, setProjectId] = useState<string>(defaultProject?.value ?? '');
  // The project the user chose; its defaults are read again on every choice.
  const [projectChoice, setProjectChoice] = useState({ projectId: '', count: 0 });
  // Prefill from the project's default site/contact when creating inside one.
  const [siteId, setSiteId] = useState<string>(defaultProject?.siteId ?? '');
  const [contactId, setContactId] = useState<string>(defaultProject?.contactId ?? '');

  const { projectSearch, findProject } = useJobProjectOptions({
    clientId,
    projectId,
    knownProject: defaultProject,
  });

  const projectDefaults = useClientRead({
    read: (signal) => readInBackground('project-details', { projectId: projectChoice.projectId }, signal),
    deps: [projectChoice.projectId, projectChoice.count],
    enabled: projectChoice.projectId !== '' && projectChoice.projectId === projectId,
    failureMessage: 'Die Projektvorgaben konnten nicht geladen werden.',
  });
  // The read's answer is adopted during render, never in an effect.
  const [adoptedDefaults, setAdoptedDefaults] = useState(projectDefaults.data);
  if (projectDefaults.data !== adoptedDefaults) {
    setAdoptedDefaults(projectDefaults.data);
    if (projectDefaults.data) {
      const { project, client } = projectDefaults.data.details;
      if (!readOnlyClient) {
        setSelectedClient(
          jobCustomer(project.clientId, client?.id === project.clientId ? client.name : null),
        );
      }
      setSiteId(project.siteId ?? '');
      setContactId(project.contactId ?? '');
    }
  }

  const isClientLocked = Boolean(readOnlyClient || projectId);
  const lockedClientLabel = isClientLocked ? (selectedClient?.name ?? 'Kein Kunde') : undefined;

  const handleClientChange = (newClientId: string, client: ClientSelectItem | null) => {
    setSelectedClient(jobCustomer(newClientId, client?.id === newClientId ? client.name : null));
    // Sites and contacts belong to one customer; a change invalidates them.
    setSiteId('');
    setContactId('');
    if (projectId) {
      const selectedProject = findProject(projectId);
      if (selectedProject?.clientId && newClientId && selectedProject.clientId !== newClientId) {
        setProjectId('');
      }
    }
  };

  const handleProjectChange = (newProjectId: string) => {
    setProjectId(newProjectId);
    setProjectChoice((previous) => ({ projectId: newProjectId, count: previous.count + 1 }));
    if (!newProjectId) {
      setSiteId('');
      setContactId('');
      return;
    }
    const selected = findProject(newProjectId);
    if (!selected) return;
    if (!readOnlyClient) setSelectedClient(jobCustomer(selected.clientId, selected.clientName));
    // The project's default site/contact prefill the job; both stay overridable per job.
    setSiteId(selected.siteId ?? '');
    setContactId(selected.contactId ?? '');
  };

  return {
    selectedClient,
    clientId,
    projectId,
    siteId,
    setSiteId,
    contactId,
    setContactId,
    isLoadingProjectDefaults: projectDefaults.loading,
    /** The failed read of the chosen project's defaults; the job cannot be saved until it succeeds. */
    projectDefaultsFailure: projectDefaults.failure,
    projectSearch,
    isClientLocked,
    lockedClientLabel,
    handleClientChange,
    handleProjectChange,
  };
}
