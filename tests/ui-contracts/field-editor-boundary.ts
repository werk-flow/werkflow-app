// A record section's field controls download on demand; the contract holds that download and answers it.
import { moduleDownload as downloadModule } from '../../lib/ui/module-download';

export { FORM_LOAD_FAILED } from '../../lib/ui/module-download';

declare global {
  interface Window {
    /** Set by a spec that holds the download; without it the controls arrive at once. */
    uiContractFieldEditor?: {
      loads: number;
      /** Answers the open download: the module, or a failed download. */
      answer: ((loaded: boolean) => void) | null;
    };
  }
}

export function moduleDownload<M>(load: () => Promise<M>): ReturnType<typeof downloadModule<M>> {
  return downloadModule(() => {
    const held = window.uiContractFieldEditor;
    if (!held) return load();
    held.loads += 1;
    return new Promise<M>((resolve, reject) => {
      held.answer = (loaded) => {
        held.answer = null;
        if (loaded) resolve(load());
        else reject(new Error('chunk download failed'));
      };
    });
  });
}
