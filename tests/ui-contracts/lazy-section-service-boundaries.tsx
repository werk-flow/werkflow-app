// Stand-in for the four files `zeiterfassung-lazy-sections.tsx` loads. The `lazy-sections` fixture answers
// each download as the spec says; every other fixture gets the real sections.
import type { ReactElement } from 'react';
import { EntryHistory } from '@/components/zeiterfassung/entry-history';
import { PendingApprovals } from '@/components/zeiterfassung/pending-approvals';
import { CorrectionTimelineSection } from '@/components/zeiterfassung/time-correction-dialog-timeline-section';
import { VacationApprovals } from '@/components/zeiterfassung/vacation-approvals';

declare global {
  interface Window {
    holdApprovalDownloads?: Array<() => void>;
    uiContractLazySections: {
      signal: boolean;
      /** Downloads the sections started. */
      loads: number;
    };
  }
}

const real = { VacationApprovals, PendingApprovals, EntryHistory, CorrectionTimelineSection };

function LoadedSection(): ReactElement {
  return <p>Bereich geladen</p>;
}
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
  if (window.uiContractFixture !== 'lazy-sections') return resolve(real);
  const state = window.uiContractLazySections;
  state.loads += 1;
  if (state.signal) resolve(loaded);
  else reject(new TypeError('Failed to fetch dynamically imported module'));
}

// CommonJS, because Bun drops an ES export that no import reads by name, and nothing reads `then` by name.
module.exports = { then };
