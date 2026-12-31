import { requireNativeModule } from 'expo';
import { dictationEngine, type DictationEngine, type NativeDictation } from './engine';

/** The one engine of the app: the phone has one microphone. */
export const phoneDictation: DictationEngine = dictationEngine(
  requireNativeModule<NativeDictation>('WerkFlowDictation'),
);
