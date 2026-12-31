/**
 * How tests/ui-contracts/bundle.ts minifies the contract bundle. Every contract test loads the bundle again,
 * and whitespace and syntax minifying cut it by a third and its load time with it. Identifiers and
 * function names stay: a render recorder (tests/ui-contracts/render-recorder.ts) finds a component by
 * its name, and syntax minifying alone drops an unused function-expression name.
 */
export const CONTRACT_BUNDLE_MINIFY = { whitespace: true, syntax: true, keepNames: true } as const;
