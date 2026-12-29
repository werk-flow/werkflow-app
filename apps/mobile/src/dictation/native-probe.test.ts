// Rule test: the trial may inspect the local German model before the person gives any permission.
// check:changed scans apps/mobile/modules/dictation/**
import { readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';

function probe(path: string) {
  const source = readFileSync(new URL('../../modules/dictation/' + path, import.meta.url), 'utf8');
  expect(source).toContain('Name("WerkFlowDictation")');
  expect(source).toContain('AsyncFunction("germanModel")');
  return source;
}

test('the Android probe gates API 33 and asks only the on-device recognizer for German', () => {
  const source = probe('android/src/main/java/werkflow/dictation/DictationModule.kt');
  expect(source).toContain('Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU');
  expect(source).toContain('SpeechRecognizer.isOnDeviceRecognitionAvailable(');
  expect(source).toContain('SpeechRecognizer.createOnDeviceSpeechRecognizer(');
  expect(source).toContain('RecognizerIntent.EXTRA_LANGUAGE, "de-DE"');
  expect(source).toContain('.checkRecognitionSupport(');
  expect(source).toContain('.destroy()');
  expect(source).toContain('callback.close()');
  const callback = readFileSync(
    new URL(
      '../../modules/dictation/android/src/main/java/werkflow/dictation/GermanModelCallback.java',
      import.meta.url,
    ),
    'utf8',
  );
  expect(source + callback).not.toMatch(
    /[Oo]nlineLanguages|createSpeechRecognizer\(|startListening|triggerModelDownload|requestPermissions/,
  );
});

test('the iPhone probe checks the specified locale without starting recognition or installing assets', () => {
  const source = probe('ios/DictationModule.swift');
  expect(source).toContain('Locale(identifier: "de-DE")');
  expect(source).toContain('SFSpeechRecognizer(locale:');
  expect(source).toMatch(
    /return legacyDictationState\(\s*recognizer\.locale,\s*supportsOnDeviceRecognition: recognizer\.supportsOnDeviceRecognition\s*\)/,
  );
  expect(source).toContain('DictationTranscriber.installedLocales');
  expect(source).toContain('AssetInventory.status(forModules:');
  const model = readFileSync(
    new URL('../../modules/dictation/ios/GermanModel.swift', import.meta.url),
    'utf8',
  );
  expect(source + model).not.toMatch(
    /SFSpeechRecognizer\(\)|requestAuthorization|requestRecordPermission|recognitionTask|AVAudio|downloadAndInstall|assetInstallationRequest/,
  );
});
