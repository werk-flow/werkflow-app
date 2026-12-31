import { AppState } from 'react-native';
import { insertWords, notePlace } from '@/text-insertion';
import { phoneDictation } from './phone-engine';
import { dictationSession } from './session';

/** The one dictation of the app, for every field on every screen. */
export const dictation = dictationSession({
  engine: phoneDictation,
  notePlace,
  insertWords,
  app: {
    isActive: () => AppState.currentState === 'active',
    onActive: (listener) =>
      void AppState.addEventListener('change', (state) => {
        if (state === 'active') listener();
      }),
  },
});
