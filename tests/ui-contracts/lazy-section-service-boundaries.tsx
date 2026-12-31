// Stand-in for four of the files `zeiterfassung-lazy-sections.tsx` loads. A spec can hold these downloads.
// `lazy-correction-service-boundaries.tsx` stands in for the corrections, which arrive while these are held.
import { EntryHistory } from '@/components/zeiterfassung/entry-history';
import { PendingApprovals } from '@/components/zeiterfassung/pending-approvals';
import { CorrectionTimelineSection } from '@/components/zeiterfassung/time-correction-dialog-timeline-section';
import { VacationApprovals } from '@/components/zeiterfassung/vacation-approvals';
import { answerDownload, LoadedSection } from './lazy-section-downloads';

declare global {
  interface Window {
    holdApprovalDownloads?: Array<() => void>;
  }
}

const real = { VacationApprovals, PendingApprovals, EntryHistory, CorrectionTimelineSection };

const loaded = {
  VacationApprovals: LoadedSection,
  PendingApprovals: LoadedSection,
  EntryHistory: LoadedSection,
  CorrectionTimelineSection: LoadedSection,
};

/** `import()` awaits a module that exports `then`, so each import asks again, as the browser does for a file. */
function then(
  resolve: (sections: typeof real | typeof loaded) => void,
  reject: (error: Error) => void,
): void {
  if (window.holdApprovalDownloads) {
    window.holdApprovalDownloads.push(() => resolve(real));
    return;
  }
  answerDownload(real, loaded, resolve, reject);
}

// CommonJS, because Bun drops an ES export that no import reads by name, and nothing reads `then` by name.
module.exports = { then };
