/** The two rules of eslint-plugin-react-hooks that read ESLint's own tree. Every other one runs the React Compiler. */
const UNCOMPILED_RULES = new Set(['rules-of-hooks', 'exhaustive-deps']);

/**
 * What a source must hold before the React Compiler can report anything about it. The compiler reads
 * a function only when it calls a hook (`use` and a capital letter or a digit), creates JSX (which
 * closes a tag) or declares a directive that opts it in.
 */
const REACT_CODE = /\buse[A-Z0-9]|<\/|\/>|use memo|use forget/;

/**
 * eslint-plugin-react-hooks with the same findings for less work: a file without React code no longer
 * runs through Babel and the compiler, which on this repository were most of lib/ and scripts/
 * (werk-flow/werkflow-planning#1228). A rule with options always runs, since it may report the options.
 * @param {import('eslint').ESLint.Plugin} plugin
 * @returns {import('eslint').ESLint.Plugin}
 */
export function compileOnlyReactCode(plugin) {
  const rules = Object.entries(plugin.rules ?? {}).map(([name, rule]) => {
    if (UNCOMPILED_RULES.has(name)) return [name, rule];
    /** @type {import('eslint').Rule.RuleModule} */
    const gated = {
      ...rule,
      create: (context) =>
        context.options.length > 0 || REACT_CODE.test(context.sourceCode.text) ? rule.create(context) : {},
    };
    return [name, gated];
  });
  return { ...plugin, rules: Object.fromEntries(rules) };
}
