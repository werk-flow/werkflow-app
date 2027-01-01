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
const config = withUniwindConfig(getDefaultConfig(__dirname), {
  cssEntryFile: './src/global.css',
  dtsFile: './.expo/types/uniwind.d.ts',
});

// The device flows script the phone's speech engine. No other variant's bundle can hold that script.
const ENGINE = join(__dirname, 'src/dictation/phone-engine.ts');
const SCRIPTED_ENGINE = join(__dirname, 'e2e/scripted-engine.ts');
const resolveRequest = config.resolver?.resolveRequest;
module.exports = {
  ...config,
  resolver: {
    ...config.resolver,
    /** @type {NonNullable<NonNullable<typeof config.resolver>['resolveRequest']>} */
    resolveRequest(context, name, platform) {
      const found = (resolveRequest ?? context.resolveRequest)(context, name, platform);
      const isEngine = found.type === 'sourceFile' && found.filePath === ENGINE;
      return isEngine && process.env.APP_VARIANT === 'test' ? { ...found, filePath: SCRIPTED_ENGINE } : found;
    },
  },
};
