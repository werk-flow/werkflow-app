// Stand-in for the correction list's file, whose download no spec holds.
import { TimeCorrectionRequests } from '@/components/zeiterfassung/time-correction-requests';
import { answerDownload, LoadedSection } from './lazy-section-downloads';

const real = { TimeCorrectionRequests };
const loaded = { TimeCorrectionRequests: LoadedSection };

/** Asked again by each import, as in `lazy-section-service-boundaries.tsx`. */
function then(
  resolve: (sections: typeof real | typeof loaded) => void,
  reject: (error: Error) => void,
): void {
  answerDownload(real, loaded, resolve, reject);
}

// CommonJS, because Bun drops an ES export that no import reads by name, and nothing reads `then` by name.
module.exports = { then };
