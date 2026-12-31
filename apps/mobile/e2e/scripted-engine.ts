import { requireNativeModule } from 'expo';
import {
  dictationEngine,
  type DictationEngine,
  type DictationEvent,
  type NativeDictation,
} from '@/dictation/engine';
import { EMBEDDED_VARIANT } from '@/embedded-variant';
import { APP_VARIANTS } from '@/variant';
import { dictationScript } from './stand-in-dictation';

// Stands in for src/dictation/phone-engine.ts, in the `test` app alone (metro.config.js): no CI phone
// recognizes German. A flow scripts the native module, and the app's own rules run on top of it. Without a
// script every call goes to the phone's module. The permission is always the phone's own.
if (EMBEDDED_VARIANT !== 'test') throw new Error('Only the test app may script its speech engine.');

const SCRIPT_URL = `${APP_VARIANTS.test.backendUrl}/stand-in/dictation`;
const readScript = async () => dictationScript.nullable().parse(await (await fetch(SCRIPT_URL)).json());
/** What the script last said about the model. */
let model: ReturnType<typeof readScript> = Promise.resolve(null);
const readModel = () => (model = readScript());
const pause = () => new Promise((resolve) => setTimeout(resolve, 200));

function scripted(native: NativeDictation): NativeDictation {
  let tell: (event: DictationEvent) => void = () => undefined;
  let running: { attempt: number; over: boolean } | undefined;

  async function play(mine: NonNullable<typeof running>): Promise<void> {
    const { attempt } = mine;
    let told = '';
    for (; running === mine; await pause()) {
      const script = await readScript();
      if (running !== mine || !script) continue;
      const { until, words, fault } = script;
      if (fault) {
        running = undefined;
        tell({ attempt, type: 'error', reason: fault, code: 'script' });
      } else if (mine.over && until === 'final') {
        running = undefined;
        tell({ attempt, type: 'final', text: words });
      } else if (mine.over) {
        // Said again each time, because the engine gives up on a phone that stays silent.
        tell({ attempt, type: 'processing' });
      } else if (told !== `listening ${words}`) {
        told = `listening ${words}`;
        tell({ attempt, type: 'listening' });
        if (words) tell({ attempt, type: 'interim', text: words });
      }
    }
  }

  return {
    addListener(name, listener) {
      tell = listener;
      return native.addListener(name, listener);
    },
    async state() {
      const script = await model;
      if (!script) return native.state();
      return script.model === 'unclear'
        ? { model: script.model, reason: 'capabilityOnly' }
        : { model: script.model };
    },
    async install() {
      if (!(await readModel())) return native.install();
      while ((await readModel())?.model === 'missing') await pause();
    },
    async permission() {
      // The one answer before the microphone that the app waits for without a limit.
      while ((await readScript())?.until === 'starting') await pause();
      return native.permission();
    },
    askPermission: () => native.askPermission(),
    async start(attempt) {
      // Known before the script is read, so that an end that comes meanwhile counts.
      const mine = { attempt, over: false };
      running = mine;
      const script = await readScript();
      if (running !== mine) return;
      // A stand-in that stops answering ends the attempt, as a phone's failed start does.
      if (script) return play(mine);
      running = undefined;
      await Promise.all([native.start(attempt), mine.over && native.finish(attempt)]);
    },
    async finish(attempt) {
      if (running?.attempt !== attempt) return native.finish(attempt);
      running.over = true;
    },
    async cancel(attempt) {
      if (running?.attempt !== attempt) return native.cancel(attempt);
      running = undefined;
    },
  };
}

const native = requireNativeModule<NativeDictation>('WerkFlowDictation');
// A new simulator's speech service takes longer to start than the app waits for an answer. Asked here, it is up
// before a flow reaches the microphone, and the app's own limit stays as it is.
void native.state().catch(() => undefined);
const engine = dictationEngine(scripted(native));
export const phoneDictation: DictationEngine = {
  ...engine,
  async state() {
    // The app waits a few seconds for the phone's answer. A stalled simulator needs longer to read the script.
    await readModel().catch(() => undefined);
    return engine.state();
  },
};
