// @ts-check
/* eslint-disable @typescript-eslint/no-require-imports -- Metro loads this file as CommonJS */
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');
const { withUniwindConfig } = require('uniwind/metro');
/* eslint-enable @typescript-eslint/no-require-imports -- nothing below needs it */

// Expo's ignored folder takes the types uniwind writes. A fresh checkout has none.
mkdirSync(join(__dirname, '.expo/types'), { recursive: true });

// uniwind compiles the class names under src/ with the colours and corners of @werkflow/design-tokens.
module.exports = withUniwindConfig(getDefaultConfig(__dirname), {
  cssEntryFile: './src/global.css',
  dtsFile: './.expo/types/uniwind.d.ts',
});
