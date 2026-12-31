import type { WorkExecutionState } from './types';

// The words alone: a loading view shows them on every page and must not load the schemas or the list model.

export const WORK_EXECUTION_LABELS: Record<WorkExecutionState, string> = {
  not_started: 'Nicht begonnen',
  in_progress: 'In Ausführung',
  interrupted: 'Unterbrochen',
  execution_complete: 'Übergabe offen',
  handed_over: 'Übergeben',
  cancelled: 'Storniert',
};

/** The words of the job list, where parked work is a state of its own. */
export const UNIFIED_STATUS_LABELS: Record<WorkExecutionState | 'parked', string> = {
  ...WORK_EXECUTION_LABELS,
  parked: 'Geparkt',
};
