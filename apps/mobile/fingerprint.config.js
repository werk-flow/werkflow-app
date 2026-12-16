// @ts-check
// What Expo's fingerprint hashes beyond its default (docs/technical/architecture.md, "Phone app").
// Expo drops this file without a word when it throws; scripts/ci/native-fingerprint.ts then fails.
/* eslint-disable @typescript-eslint/no-require-imports -- Expo loads this file as CommonJS */
const { createRequire } = require('node:module');
const { dirname, relative, sep } = require('node:path');
/* eslint-enable @typescript-eslint/no-require-imports -- nothing below needs it */

/** A package's folder, found from the package that depends on it. */
const folderOf = (/** @type {string} */ name, from = __filename) =>
  dirname(createRequire(from).resolve(`${name}/package.json`));
const expo = folderOf('expo');
const expoFile = `${expo}/package.json`;

/**
 * The packages that write the native projects or compile into them, which Expo leaves out or reads
 * by version alone. A minor update of one, or a patch in patches/, changes the build.
 */
const builders = [
  folderOf('react-native'),
  folderOf('@expo/config-plugins', expoFile),
  folderOf('@expo/prebuild-config', `${folderOf('@expo/cli', expoFile)}/package.json`),
  folderOf('expo-modules-autolinking', expoFile),
];

/** @type {import('expo/fingerprint').Config} */
const config = {
  // Expo's default reads a native module by its version, and a patch does not change the version.
  nativeModuleSourceType: 'files',
  configPluginSourceType: 'files',
  extraSources: builders.map((folder) => ({
    type: 'dir',
    filePath: relative(__dirname, folder).split(sep).join('/'),
    reasons: ['nativeBuilder'],
  })),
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
