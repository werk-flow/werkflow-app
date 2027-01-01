// @ts-check
// What Expo's fingerprint hashes beyond its default (docs/technical/architecture.md, "Phone app").
// Expo drops this file without a word when it throws; scripts/ci/native-fingerprint.ts then fails.
/* eslint-disable @typescript-eslint/no-require-imports -- Expo loads this file as CommonJS */
const { createRequire } = require('node:module');
const { dirname, relative, sep } = require('node:path');
/* eslint-enable @typescript-eslint/no-require-imports -- nothing below needs it */

/** The package.json of a package, as the packages on the way to it resolve it. */
const packageFile = (/** @type {string[]} */ ...path) =>
  path.reduce((from, name) => createRequire(from).resolve(`${name}/package.json`), __filename);

/**
 * The packages that write the native projects or compile into them, which Expo leaves out or reads
 * by version alone. A minor update of one, or a patch in patches/, changes the build.
 */
const builders = [
  packageFile('react-native'),
  packageFile('react-native', '@react-native/codegen'),
  packageFile('react-native', '@react-native/gradle-plugin'),
  packageFile('expo', 'expo-modules-autolinking'),
  packageFile('expo', '@expo/cli', '@expo/prebuild-config'),
  packageFile('expo', '@expo/cli', '@expo/prebuild-config', '@expo/image-utils'),
  packageFile('expo', '@expo/config-plugins'),
  // They write the property lists, the Xcode project and the Android manifest.
  packageFile('expo', '@expo/config-plugins', '@expo/plist'),
  packageFile('expo', '@expo/config-plugins', 'xcode'),
  packageFile('expo', '@expo/config-plugins', 'xml2js'),
];

/** @type {import('expo/fingerprint').Config} */
const config = {
  // Expo's default reads a native module by its version, and a patch does not change the version.
  nativeModuleSourceType: 'files',
  configPluginSourceType: 'files',
  // Gradle builds these plugins in node_modules before Expo fingerprints the app. A clean
  // update export has their sources but none of the compiler output or session files.
  ignorePaths: [
    '**/node_modules/@react-native/gradle-plugin/{build,*/build,.gradle,.kotlin}/**/*',
    '**/node_modules/expo-modules-autolinking/android/expo-gradle-plugin/{build,*/build,.gradle,.kotlin}/**/*',
    // Expo already ignores build and .gradle under *-gradle-plugin, but not Kotlin sessions.
    '**/node_modules/expo-*/*-gradle-plugin/.kotlin/**/*',
  ],
  extraSources: [
    // The previous sender would upload a draft's photos before its author released them.
    { type: 'contents', id: 'reportPhotoStore', contents: '1', reasons: ['storeCompatibility'] },
    // Version 1 takes a waiting lost membership without stopping the bookings, and would send them.
    { type: 'contents', id: 'materialBookingStore', contents: '2', reasons: ['storeCompatibility'] },
    // Older senders cannot settle an outcome or recover its refusal.
    { type: 'contents', id: 'visitOutcomeStore', contents: '1', reasons: ['storeCompatibility'] },
    // Version 1 reads a decision refusal as lost membership and would expire unrelated work.
    { type: 'contents', id: 'customerDecisionStore', contents: '2', reasons: ['storeCompatibility'] },
    // An older reader does not know the mark of an ended session and would open that session.
    { type: 'contents', id: 'sessionEndMark', contents: '1', reasons: ['storeCompatibility'] },
    // Older senders do not see a stop that waits beside the database and would send its time again.
    { type: 'contents', id: 'timeStopStore', contents: '1', reasons: ['storeCompatibility'] },
    ...builders.map((file) => ({
      type: /** @type {const} */ ('dir'),
      filePath: relative(__dirname, dirname(file)).split(sep).join('/'),
      reasons: ['nativeBuilder'],
    })),
  ],
  // The balanced preset's skips, then two files that only a committed android/ or ios/ reads.
  sourceSkips: [
    'PackageJsonAndroidAndIosScriptsIfNotContainRun',
    'ExpoConfigVersions',
    'ExpoConfigRuntimeVersionIfString',
    'EasJson',
    'Easignore',
    'AutolinkingConfigPaths',
    'GitIgnore',
    'PackageJsonScriptsAll',
  ],
};
module.exports = config;
