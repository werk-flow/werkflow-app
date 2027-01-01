import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';

const JOB_ID = '9a000000-0000-4000-8000-000000000163';

/** An execution-complete job whose handover was never opened: no package, no draft. */
export function firstOpenWorkspace(withSources: boolean): WorkHandoverWorkspace {
  return {
    targetType: 'job',
    targetId: JOB_ID,
    targetSnapshot: {
      targetType: 'job',
      targetId: JOB_ID,
      number: 'AUF-2026-163',
      title: 'Thermostat tauschen',
      customerName: 'Familie Muster',
      contactName: null,
      contactRole: null,
      contactEmail: null,
      contactPhone: null,
      siteName: null,
      siteAddress: null,
    },
    executionState: 'execution_complete',
    executionVersion: 3,
    packageId: '9a000000-0000-4000-8000-000000000164',
    packageVersion: 0,
    packageState: 'missing',
    currentReleaseId: null,
    currentReleaseNumber: null,
    currentReleaseDocumentId: null,
    commercialReadiness: null,
    selectedSourceKeys: [],
    staleSourceCount: 0,
    availableSources: withSources
      ? [
          {
            key: 'artifact:9a000000-0000-4000-8000-000000000165',
            kind: 'work_artifact_revision',
            label: 'Arbeitsbericht Thermostat',
            description: 'Freigegebener Arbeitsnachweis · Version 1',
            workArtifactRevisionId: '9a000000-0000-4000-8000-000000000165',
            documentId: null,
            documentVersionNumber: null,
            documentStoragePath: null,
            childHandoverReleaseId: null,
          },
        ]
      : [],
    gateSnapshot: {},
    gateFingerprint: 'contract-gates',
    releases: [],
    events: [],
  };
}
