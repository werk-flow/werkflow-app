import type {
  ExpoSpeechRecognitionErrorCode,
  ExpoSpeechRecognitionModule,
  ExpoSpeechRecognitionOptions,
} from 'expo-speech-recognition';
import { runGermanModelTrial } from './model-trial.fixture';

type Phone = { os: 'android'; api: number } | { os: 'ios'; version: number };
type Download = typeof ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload;
type Events = {
  result: (text: string, isFinal: boolean) => void;
  error: (code: ExpoSpeechRecognitionErrorCode) => void;
  end: () => void;
};

// Script only the native boundary. No Expo runtime, audio or OS prompts in Bun.
function fakeNative() {
  const calls: unknown[] = [];
  const probed = Promise.withResolvers<void>();
  const script: {
    microphone: 'undetermined' | 'denied' | 'granted';
    model: Promise<string>;
    selectedLocale: string;
  } = { microphone: 'granted', model: Promise.resolve('installed'), selectedLocale: 'de-DE' };

  return {
    calls,
    script,
    probed: probed.promise,
    async getMicrophonePermissionsAsync() {
      calls.push('getMicrophonePermissionsAsync');
      return script.microphone;
    },
    async requestMicrophonePermissionsAsync() {
      calls.push('requestMicrophonePermissionsAsync');
      script.microphone = 'denied';
      return script.microphone;
    },
    requireNativeModule(name: string) {
      return {
        germanModel: () => {
          calls.push(name + '.germanModel');
          probed.resolve();
          return script.model;
        },
      };
    },
    async androidTriggerOfflineModelDownload(options: Parameters<Download>[0]): ReturnType<Download> {
      calls.push({ download: options });
      return { status: 'download_success', message: '' };
    },
    start(options: ExpoSpeechRecognitionOptions) {
      calls.push({ start: options });
    },
    dictationTranscriber(locale: string, preset: 'shortDictation') {
      calls.push({ dictationTranscriber: { locale, preset } });
      return { locale: script.selectedLocale, analyze: () => calls.push('analyze') };
    },
    abort() {
      calls.push('abort');
    },
  };
}

export function offlineTrial(phone: Phone) {
  const native = fakeNative();
  const probe = () => runGermanModelTrial(native.requireNativeModule);
  const finals: string[] = [];
  let field: string | null = 'A';
  let generation = 0;
  let session: Events | undefined;
  let accepting = false;

  function cancel() {
    generation++;
    if (!accepting) return;
    accepting = false;
    native.abort();
  }

  function listen(target: string) {
    // Expo events have no attempt id. Assume end drains the old stream before another start.
    accepting = true;
    const events: Events = {
      result(text, isFinal) {
        if (!isFinal || !accepting || session !== events) return;
        accepting = false;
        finals.push(target + ':' + text);
      },
      error() {
        if (session === events) accepting = false;
      },
      end() {
        if (session !== events) return;
        accepting = false;
        session = undefined;
      },
    };
    session = events;
  }

  async function attempt() {
    if (!field || session) return;
    if (phone.os === 'android' ? phone.api < 33 : phone.version < 26) return;
    const id = ++generation;
    let permission = await native.getMicrophonePermissionsAsync();
    if (id !== generation) return;
    if (permission === 'undetermined') permission = await native.requestMicrophonePermissionsAsync();
    if (id !== generation || permission !== 'granted') return;
    const verdict = await probe();
    if (id !== generation || verdict !== 'installed') return;

    if (phone.os === 'android') {
      listen(field);
      native.start({
        lang: 'de-DE',
        requiresOnDeviceRecognition: true,
        recordingOptions: { persist: false },
      });
    } else {
      const transcriber = native.dictationTranscriber('de-DE', 'shortDictation');
      if (transcriber.locale !== 'de-DE') return;
      listen(field);
      transcriber.analyze();
    }
  }

  return {
    native,
    finals,
    probe,
    attempt,
    async download() {
      if (phone.os !== 'android' || phone.api < 33) return;
      await native.androidTriggerOfflineModelDownload({ locale: 'de-DE' });
      return probe();
    },
    focus(next: string | null) {
      cancel();
      field = next;
    },
    cancel,
    events() {
      if (!session) throw new Error('No recognition session');
      return session;
    },
  };
}
