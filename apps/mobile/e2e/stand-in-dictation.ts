import { z } from '@werkflow/contracts/zod';

/** What a flow scripts for the phone's speech engine (scripted-engine.ts). */
export const dictationScript = z.object({
  /** Whether German is on the phone. A download runs until it is `installed`. */
  model: z.enum(['installed', 'missing']).default('installed'),
  /**
   * How far a dictation goes. It waits there until the flow scripts the next step. The last words come only
   * once the person ended the dictation: before that, `final` listens.
   */
  until: z.enum(['starting', 'listening', 'final']).default('final'),
  /** The preview and the last words. Without any, the phone understood nothing. */
  words: z.string().default(''),
  /** Ends a dictation as it starts. `dictationOff` has the longest message. */
  fault: z.enum(['failed', 'dictationOff']).optional(),
});

/** `/stand-in/dictation`: a query sets the script, and without one the app reads it. A sign-in ends it. */
export function createStandInDictation() {
  let script: z.infer<typeof dictationScript> | null = null;
  return (query: URLSearchParams) => {
    if (query.size) script = dictationScript.parse(Object.fromEntries(query));
    return script;
  };
}
