/**
 * What the living Grundlagen page reads from the app's compiled stylesheet (app/globals.css and the
 * utilities the product uses), so that the page holds no second list of values.
 */

/** Makes the `:hover`, `:active` and `:focus-visible` rules also match `data-shown-state="<state>"`. */
export function exposeInteractionStates(): void {
  for (const style of document.querySelectorAll('style'))
    style.textContent = (style.textContent ?? '').replace(
      // An escaped colon belongs to a utility's name (`hover\:bg-accent`), not to a pseudo-class.
      /(?<!\\):(hover|active|focus-visible)(?![\w-])/g,
      ":is(:$1, [data-shown-state~='$1'])",
    );
}

function styleRules(rules: CSSRuleList): CSSStyleRule[] {
  return [...rules].flatMap((rule) => {
    if (rule instanceof CSSStyleRule) return [rule];
    return rule instanceof CSSGroupingRule ? styleRules(rule.cssRules) : [];
  });
}

function appRules(): CSSStyleRule[] {
  return [...document.styleSheets].flatMap((sheet) => styleRules(sheet.cssRules));
}

/** The properties a rule sets, with those after a nested `@supports`, which the browser keeps as rules of their own. */
function declaredNames(rule: CSSRule): string[] {
  const own = 'style' in rule && rule.style instanceof CSSStyleDeclaration ? [...rule.style] : [];
  const nested = 'cssRules' in rule && rule.cssRules instanceof CSSRuleList ? [...rule.cssRules] : [];
  return [...own, ...nested.flatMap(declaredNames)];
}

/** Every custom property declared on `:root`, in the stylesheet's order, with its value in the shown theme. */
export function rootTokens(): Map<string, string> {
  const names = appRules()
    .filter((rule) => rule.selectorText.split(',').some((selector) => selector.trim() === ':root'))
    .flatMap(declaredNames)
    .filter((name) => name.startsWith('--'));
  const root = getComputedStyle(document.documentElement);
  return new Map([...new Set(names)].map((name) => [name, root.getPropertyValue(name).trim()]));
}

/** The app's own colour tokens. `--color-*` is Tailwind's alias of the same token. */
export function colorTokens(): Map<string, string> {
  return new Map(
    [...rootTokens()].filter(([name, value]) => !name.startsWith('--color-') && CSS.supports('color', value)),
  );
}

/** The largest length in a computed value: the step's own size, or how far a shadow reaches. */
function reach(value: string): number {
  return Math.max(0, ...[...value.matchAll(/([\d.e+]+)px/g)].map(([, length]) => Number(length)));
}

/**
 * The steps of one utility family the product uses (`rounded`, `gap`, `shadow`), each with the
 * value of `property` the stylesheet gives it, smallest first.
 */
export function utilitySteps(family: string, property: string): { name: string; value: string }[] {
  const selector = new RegExp(String.raw`^\.${family}(?:-[a-z\d]+(?:\\\.\d+)?)?$`);
  const probe = document.body.appendChild(document.createElement('div'));
  const steps = appRules()
    .filter((rule) => selector.test(rule.selectorText))
    .map((rule) => {
      const name = rule.selectorText.slice(1).replaceAll('\\', '');
      probe.className = name;
      return { name, value: getComputedStyle(probe).getPropertyValue(property) };
    });
  probe.remove();
  return steps.sort((one, other) => reach(one.value) - reach(other.value));
}
