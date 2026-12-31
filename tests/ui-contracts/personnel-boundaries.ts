import type { OwnPersonnelActions, PersonnelLifecycleView } from '@/lib/personnel/lifecycle-actions';
import { handOverWorkInputSchema } from '@/lib/personnel/open-work';
import './aufgaben-state';
import { answerReads, unexpectedRead } from './background-read-boundaries';

type PersonnelActions = typeof import('@/lib/personnel/lifecycle-actions');
type HandoverActions = typeof import('@/lib/personnel/handover-actions');
type UploadClient = typeof import('@/lib/documents/upload-client');

declare global {
  interface Window {
    /** Set before the bundle loads: what the person's own read answers, instead of one released document. */
    uiContractOwnPersonnel?: { rejectRead: boolean; data?: Partial<OwnPersonnelActions> };
    /** Set before the bundle loads: another record than the untouched one, seen by another role than Admin. */
    uiContractPersonnelSetup?: {
      snapshot?: Partial<PersonnelLifecycleView>;
      canManage?: boolean;
      canAdministerAccess?: boolean;
    };
    uiContractPersonnel: {
      snapshot: PersonnelLifecycleView;
      rejectUpload: boolean;
      /** The upload waits for `releaseUpload` before it is answered. */
      holdUpload: boolean;
      releaseUpload: (() => void) | null;
      rejectRead: boolean;
      holdRead: boolean;
      releaseRead: (() => void) | null;
      uploads: number;
      reads: number;
      rejectAcknowledgement: boolean;
      acknowledgements: number;
      /** Each employment step the dialog sent, in order. */
      employmentSteps: string[];
      /** The next employment save is refused: someone else recorded the exit in between. */
      refuseEmploymentStep: boolean;
      /** The target per job of each handover the dialog sent, in order. */
      handovers: Record<string, string>[];
      /** The next handover is refused: the last open job went to someone else in between. */
      refuseHandover: boolean;
    };
  }
}

function initializePersonnelBoundary(): PersonnelLifecycleView {
  const snapshot: PersonnelLifecycleView = {
    employeeRecordId: 'contract-employee',
    userId: 'contract-user',
    access: {
      id: null,
      state: 'not_configured',
      storedState: null,
      effectiveAt: null,
      scheduledState: null,
      scheduledFor: null,
      version: 0,
    },
    employment: {
      id: null,
      state: null,
      effectiveOn: null,
      scheduledState: null,
      scheduledFor: null,
      version: 0,
    },
    plans: [],
    templates: [],
    documents: [],
    transitionInventory: { openWork: [], strandedResponsibilities: [] },
    // A member without an access lifecycle, employed and without a planned step.
    steps: {
      access: ['suspend_now', 'schedule_suspension', 'end_access', 'activate_now'],
      employment: ['record_notice', 'plan_exit', 'exit', 'mark_inactive'],
    },
    handoverFrom: '2026-10-01',
    ...window.uiContractPersonnelSetup?.snapshot,
  };
  window.uiContractPersonnel = {
    snapshot,
    rejectUpload: false,
    holdUpload: false,
    releaseUpload: null,
    rejectRead: false,
    holdRead: false,
    releaseRead: null,
    uploads: 0,
    reads: 0,
    rejectAcknowledgement: false,
    acknowledgements: 0,
    employmentSteps: [],
    refuseEmploymentStep: false,
    handovers: [],
    refuseHandover: false,
  };
  // This independent initial route value never receives refreshed server props.
  return structuredClone(snapshot);
}

export async function getPersonnelLifecycle(
  employeeRecordId: Parameters<PersonnelActions['getPersonnelLifecycle']>[0],
): ReturnType<PersonnelActions['getPersonnelLifecycle']> {
  const state = window.uiContractPersonnel;
  if (employeeRecordId !== state.snapshot.employeeRecordId)
    throw new Error('Unexpected personnel read scope.');
  state.reads += 1;
  if (state.holdRead) {
    await new Promise<void>((resolveRead) => {
      state.releaseRead = () => {
        state.holdRead = false;
        state.releaseRead = null;
        resolveRead();
      };
    });
  }
  if (state.rejectRead) return { success: false, error: 'load_failed' };
  return { success: true, data: structuredClone(state.snapshot) };
}

export async function uploadPersonnelDocumentDirect(
  input: Parameters<UploadClient['uploadPersonnelDocumentDirect']>[0],
): ReturnType<UploadClient['uploadPersonnelDocumentDirect']> {
  const state = window.uiContractPersonnel;
  if (state.holdUpload) {
    await new Promise<void>((resolveUpload) => {
      state.releaseUpload = resolveUpload;
    });
  }
  if (state.rejectUpload) return { success: false, error: 'not_authorized' };
  if (input.employeeRecordId !== state.snapshot.employeeRecordId)
    throw new Error('Unexpected personnel upload scope.');
  state.uploads += 1;
  const documentId = `contract-document-${state.uploads}`;
  state.snapshot = {
    ...state.snapshot,
    documents: [
      ...state.snapshot.documents,
      {
        id: documentId,
        documentId,
        displayName: input.file.name,
        documentType: input.documentType,
        accessClass: input.accessClass,
        evidenceState: input.evidenceState,
        validUntil: input.validUntil ?? null,
        currentVersionNumber: 1,
        releasedToEmployee: false,
        deletedAt: null,
        version: 1,
      },
    ],
  };
  // Persistence succeeds without Realtime delivery or any action RSC patch.
  return { success: true, data: { documentId } };
}

/**
 * Records the employment step. A refused save moves the person to „Ausgeschieden“ first, as a
 * concurrent exit would, so the reload offers other steps.
 */
export async function setPersonnelEmploymentTransition(
  input: Parameters<PersonnelActions['setPersonnelEmploymentTransition']>[0],
): ReturnType<PersonnelActions['setPersonnelEmploymentTransition']> {
  const state = window.uiContractPersonnel;
  if (typeof input !== 'object' || input === null || !('transitionKind' in input))
    throw new Error('Unexpected employment transition input');
  state.employmentSteps.push(String(input.transitionKind));
  if (state.refuseEmploymentStep) {
    state.refuseEmploymentStep = false;
    state.snapshot = {
      ...state.snapshot,
      employment: {
        ...state.snapshot.employment,
        state: 'exited',
        version: state.snapshot.employment.version + 1,
      },
      steps: { ...state.snapshot.steps, employment: ['reactivate', 'reverse', 'plan_start'] },
    };
    return { success: false, error: 'transition_not_allowed' };
  }
  return { success: true, data: { lifecycleId: 'contract-employment-lifecycle' } };
}

/** Hands the chosen jobs over. A refused handover first takes the last open job away, as a colleague's would. */
export async function handOverPersonnelWork(
  input: Parameters<HandoverActions['handOverPersonnelWork']>[0],
): ReturnType<HandoverActions['handOverPersonnelWork']> {
  const state = window.uiContractPersonnel;
  const { rows } = handOverWorkInputSchema.parse(input);
  state.handovers.push(Object.fromEntries(rows.map((row) => [row.jobId, row.targetEmployeeRecordId])));
  const refused = state.refuseHandover;
  state.refuseHandover = false;
  const { openWork } = state.snapshot.transitionInventory;
  state.snapshot = {
    ...state.snapshot,
    transitionInventory: {
      ...state.snapshot.transitionInventory,
      openWork: refused
        ? openWork.slice(0, -1)
        : openWork.filter((job) => !rows.some((row) => row.jobId === job.jobId)),
    },
  };
  if (refused) return { success: false, error: 'stale_handover' };
  return { success: true, data: { handedOver: rows.length } };
}

export async function acknowledgePersonnelRequirement(): ReturnType<
  PersonnelActions['acknowledgePersonnelRequirement']
> {
  if (window.uiContractPersonnel.rejectAcknowledgement)
    return { success: false, error: 'requirement_not_open' };
  return unexpectedPersonnelAction();
}

async function unexpectedPersonnelAction(): Promise<never> {
  throw new Error('Unexpected personnel operation in isolated UI contracts.');
}
export async function getOwnPersonnelActions(): ReturnType<PersonnelActions['getOwnPersonnelActions']> {
  if (window.uiContractOwnPersonnel?.rejectRead) return { success: false, error: 'load_failed' };
  return {
    success: true,
    data: {
      organizationId: 'contract-organization',
      employeeRecordId: window.uiContractPersonnel.snapshot.employeeRecordId,
      prestart: false,
      requirements: [],
      documents: [
        {
          id: 'contract-released-document',
          documentId: 'contract-file',
          displayName: 'Willkommen.txt',
          documentType: 'Willkommensunterlage',
          accessClass: 'personnel_standard',
          evidenceState: 'valid',
          validUntil: null,
          currentVersionNumber: 1,
          releasedToEmployee: true,
          deletedAt: null,
          version: 1,
        },
      ],
      ...window.uiContractOwnPersonnel?.data,
    },
  };
}
export async function acknowledgePersonnelDocument(
  input: Parameters<PersonnelActions['acknowledgePersonnelDocument']>[0],
): ReturnType<PersonnelActions['acknowledgePersonnelDocument']> {
  if (
    !input ||
    typeof input !== 'object' ||
    !('documentVersionNumber' in input) ||
    input.documentVersionNumber !== 1
  )
    throw new Error('Unexpected receipt version');
  if (window.uiContractPersonnel.rejectAcknowledgement) return { success: false, error: 'not_authorized' };
  window.uiContractPersonnel.acknowledgements += 1;
  return { success: true, data: { acknowledgementId: 'contract-receipt' } };
}
export const createPersonnelOnboardingPlan = unexpectedPersonnelAction;
export const exportPersonnelLifecycleManifest = unexpectedPersonnelAction;
export const getPersonnelDocumentSignedUrl = unexpectedPersonnelAction;
export const savePersonnelOnboardingRequirement = unexpectedPersonnelAction;
export const setPersonnelAccessTransition = unexpectedPersonnelAction;
export const setPersonnelDocumentRelease = unexpectedPersonnelAction;
export const uploadDocumentDirect = unexpectedPersonnelAction;
export const getSchoolDaysForRecord = unexpectedPersonnelAction;
export async function addSchoolDay(): Promise<
  import('@/lib/personnel/school-day-actions').SchoolDayWriteResult
> {
  if (window.uiContractFixture !== 'sickness-record') return unexpectedPersonnelAction();
  return { success: false, error: 'not_an_apprentice' };
}
export const endSchoolDay = unexpectedPersonnelAction;
export const cancelSchoolDay = unexpectedPersonnelAction;

/** The record the page starts with. */
export const personnelInitialData = initializePersonnelBoundary();

answerReads({
  'own-personnel-actions': () => {
    window.uiContractAufgaben.ownActionReads += 1;
    return getOwnPersonnelActions();
  },
  'personnel-lifecycle': (input) =>
    input && typeof input === 'object' && 'employeeRecordId' in input
      ? getPersonnelLifecycle(String(input.employeeRecordId))
      : unexpectedRead('personnel-lifecycle', input),
});
