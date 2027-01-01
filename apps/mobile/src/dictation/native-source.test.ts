// Rule test: no path of the native dictation can reach a network recognizer, write sound to a file or log.
// check:changed scans apps/mobile/modules/dictation/**
import { readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';

const folder = new URL('../../modules/dictation/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, folder), 'utf8');

const android = ['Dictation.java', 'GermanModelCallback.java', 'GermanDownload.java', 'DictationModule.kt']
  .map((file) => read(`android/src/main/java/werkflow/dictation/${file}`))
  .join('\n');
const ios = [
  'AnalyzerRecognizer',
  'Dictation',
  'DictationModule',
  'GermanModel',
  'LegacyRecognizer',
  'Microphone',
]
  .map((file) => read(`ios/${file}.swift`))
  .join('\n');

test('Android makes only the on-device recognizer, and only from Android 13', () => {
  expect(android.match(/create\w*SpeechRecognizer\(/g)).not.toContain('createSpeechRecognizer(');
  expect(android).toMatch(
    /if \(Build\.VERSION\.SDK_INT < Build\.VERSION_CODES\.TIRAMISU\) throw UnsupportedOperationException\(\)\s+SpeechRecognizer\.createOnDeviceSpeechRecognizer\(context\)/,
  );
});

test('every iPhone request before iOS 26 must stay on the device and names German', () => {
  expect(ios.match(/SFSpeech\w*RecognitionRequest\(\)/g)).toHaveLength(1);
  expect(ios).toContain('request.requiresOnDeviceRecognition = true');
  expect(ios).not.toContain('requiresOnDeviceRecognition = false');
  expect(ios).not.toContain('SFSpeechRecognizer()');
});

test('sound and words stay in memory', () => {
  expect(android).not.toMatch(/\bLog\.|println|java\.io|java\.nio|EXTRA_AUDIO_SOURCE|MediaRecorder/);
  expect(ios).not.toMatch(
    /AVAudioFile|ExtAudioFile|AVAudioRecorder|FileManager|FileHandle|NSLog|os_log|Logger|print\(/,
  );
});

test('only the install function loads a model', () => {
  const [before, install] = read('android/src/main/java/werkflow/dictation/DictationModule.kt').split(
    'private suspend fun installGerman(',
  );
  const loads = /triggerModelDownload\(|GermanDownload\.start\(/g;
  expect(before).not.toMatch(loads);
  expect(install?.match(loads)).toHaveLength(2);
  // Only `GermanDownload.start` reaches the two in its own file.
  expect(android.match(/triggerModelDownload\(/g)).toHaveLength(3);
  expect(ios.match(/downloadAndInstall\(/g)).toHaveLength(1);
  expect(ios.split('func installGerman()')[0]?.split('AnalyzerRecognizer: Recognizer').at(-1)).not.toContain(
    'downloadAndInstall',
  );
});
