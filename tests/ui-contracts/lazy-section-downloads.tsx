// How the `lazy-sections` fixture answers a section's download. Every other fixture gets the real section.
import type { ReactElement } from 'react';

declare global {
  interface Window {
    uiContractLazySections: {
      signal: boolean;
      /** Downloads the sections started. */
      loads: number;
    };
  }
}

export function LoadedSection(): ReactElement {
  return <p>Bereich geladen</p>;
}

export function answerDownload<Real, Loaded>(
  real: Real,
  loaded: Loaded,
  resolve: (sections: Real | Loaded) => void,
  reject: (error: Error) => void,
): void {
  if (window.uiContractFixture !== 'lazy-sections') return resolve(real);
  const state = window.uiContractLazySections;
  state.loads += 1;
  if (state.signal) resolve(loaded);
  else reject(new TypeError('Failed to fetch dynamically imported module'));
}
