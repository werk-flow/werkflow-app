import postcss, { type AtRule, type ChildNode, type Container, type Root } from 'postcss';

/** At-rules that only hold other rules; every other one is a rule of its own. */
const CONTAINERS = new Set(['layer', 'media', 'supports', 'container', 'scope', 'starting-style']);
const VARIABLE = /--[\w-]+/g;

type StyleRule = {
  /** The rule with the at-rules around it, as the stylesheet writes them. */
  text: string;
  /** For each selector, the classes an element or its surroundings need; one without any always applies. */
  classes: readonly (readonly string[])[];
  /** The custom property this rule does nothing but define, which then counts only where it is read. */
  defines: string | undefined;
  reads: readonly string[];
};

/** What a page can show of the stylesheet: the class names and custom properties its code spells. */
export type StyleUse = { classes: readonly string[]; variables: readonly string[] };

/** Splits at the commas that stand outside every bracket. */
function selectorsOf(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let part = '';
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector.charAt(index);
    if (character === '\\') {
      part += character + selector.charAt((index += 1));
      continue;
    }
    if (character === '(' || character === '[') depth += 1;
    if (character === ')' || character === ']') depth -= 1;
    if (character === ',' && depth === 0) {
      parts.push(part);
      part = '';
    } else if (depth === 0) part += character;
  }
  return [...parts, part];
}

/**
 * The classes a selector cannot match without. Those inside `:is()`, `:not()` and their like are left
 * out, so the rule counts for more pages, never for fewer.
 */
function requiredClasses(selector: string): string[] {
  return [...selector.matchAll(/\.((?:\\[0-9a-f]{1,6}\s?|\\.|[\w-]|[^\x00-\x7F])+)/gi)].map(([, name = '']) =>
    name.replace(/\\(?:([0-9a-f]{1,6})\s?|(.))/gi, (_, code: string | undefined, character: string) =>
      code === undefined ? character : String.fromCodePoint(Number.parseInt(code, 16)),
    ),
  );
}

const ruleOf = (text: string, classes: StyleRule['classes'], defines?: string): StyleRule => ({
  text,
  classes,
  defines,
  reads: [...text.matchAll(VARIABLE)].map(([name]) => name).filter((name) => name !== defines),
});

/**
 * The cascade layers in the order the stylesheet first names them, which is the order they win in. A
 * rule can so change which of two unchanged rules applies, by naming a layer earlier.
 */
function layerOrder(sheet: Root): StyleRule[] {
  const names = new Set<string>();
  const walk = (parent: Container<ChildNode>, outer: string): void => {
    for (const node of parent.nodes ?? []) {
      // A style rule can hold a layer too, and names it as one outside does.
      if (node.type === 'rule') walk(node, outer);
      if (node.type !== 'atrule') continue;
      const layers = node.name === 'layer' ? node.params.split(',').map((name) => outer + name.trim()) : [];
      for (const name of layers) names.add(name);
      if (node.nodes) walk(node, layers[0] === undefined ? outer : `${layers[0]}.`);
    }
  };
  walk(sheet, '');
  return names.size ? [ruleOf(`@layer ${[...names].join(', ')}`, [[]])] : [];
}

const byProperty = (one: StyleRule, other: StyleRule): number =>
  (one.defines ?? '').localeCompare(other.defines ?? '');

/**
 * What a rule declares, the rules inside it included: a body for each custom property it defines, and
 * one for the rest. Each keeps its declarations in order, for of two that compete the later one wins.
 */
function declarationsOf(parent: Container<ChildNode>): { rest: string; definitions: Map<string, string> } {
  const definitions = new Map<string, string>();
  let rest = '';
  const define = (name: string, text: string): unknown =>
    definitions.set(name, (definitions.get(name) ?? '') + text);
  for (const node of parent.nodes ?? []) {
    if (node.type === 'comment') continue;
    if (node.type === 'decl' && node.prop.startsWith('--')) define(node.prop, `${node.toString()};`);
    else if (node.type === 'decl' || !node.nodes) rest += `${node.toString()};`;
    else {
      const head = node.type === 'rule' ? node.selector : `@${node.name} ${node.params}`;
      const inner = declarationsOf(node);
      for (const [name, text] of inner.definitions) define(name, `${head}{${text}}`);
      if (inner.rest) rest += `${head}{${inner.rest}}`;
    }
  }
  return { rest, definitions };
}

/**
 * Splits a compiled stylesheet into rules, in the order the cascade reads them. Definitions of
 * different custom properties never compete: Tailwind orders its own by first use, so they are sorted.
 */
export function readStylesheet(css: string): StyleRule[] {
  const sheet = postcss.parse(css);
  const rules = layerOrder(sheet);
  const registered: StyleRule[] = [];
  const walk = (parent: Container<ChildNode>, around: string): void => {
    for (const node of parent.nodes ?? []) {
      if (node.type === 'comment') continue;
      if (node.type === 'atrule' && node.nodes && CONTAINERS.has(node.name)) {
        walk(node, `${around}@${node.name} ${node.params} `);
        continue;
      }
      if (node.type !== 'rule') {
        const text = `${around}${node.toString()}`;
        if (isPropertyRule(node)) registered.push(ruleOf(text, [[]], node.params.trim()));
        else rules.push(ruleOf(text, [[]]));
        continue;
      }
      const classes = selectorsOf(node.selector).map(requiredClasses);
      const { rest, definitions } = declarationsOf(node);
      const text = (body: string): string => `${around}${node.selector}{${body}}`;
      rules.push(
        ...[...definitions].map(([name, body]) => ruleOf(text(body), classes, name)).sort(byProperty),
      );
      if (rest) rules.push(ruleOf(text(rest), classes));
    }
  };
  walk(sheet, '');
  return [...rules, ...registered.sort(byProperty)];
}

const isPropertyRule = (node: ChildNode): node is AtRule =>
  node.type === 'atrule' && node.name === 'property';

/** Every class name a rule of the stylesheet asks for. */
export const requiredNames = (rules: readonly StyleRule[]): ReadonlySet<string> =>
  new Set(rules.flatMap((rule) => rule.classes.flat()));

/** Reads which of `names` a file spells, wherever Tailwind would find them. */
export function classReader(names: ReadonlySet<string>): (text: string) => string[] {
  // A name that holds a quote or a brace is no whole word below.
  const quoted = [...names].filter((name) => /["'`{}]/.test(name));
  return (text) => [
    ...new Set([...text.split(/[\s"'`{}]+/), ...(text.match(/[\w-]+/g) ?? [])]).intersection(names),
    ...quoted.filter((name) => text.includes(name)),
  ];
}

/**
 * The rules of two stylesheets that can make a page look different: those only one sheet holds, and
 * those that read a custom property one of them defines. Sheets that order their common rules
 * differently keep every rule, for the cascade reads them in that order.
 */
export function changedRules(
  base: readonly StyleRule[],
  head: readonly StyleRule[],
): [StyleRule[], StyleRule[]] {
  const [before, after] = [new Set(base.map(({ text }) => text)), new Set(head.map(({ text }) => text))];
  const common = (rules: readonly StyleRule[]): string[] =>
    rules.map(({ text }) => text).filter((text) => before.has(text) && after.has(text));
  if (common(base).join('\n') !== common(head).join('\n')) return [[...base], [...head]];
  const all = [...base, ...head];
  const kept = new Set(
    all.filter(({ text }) => !before.has(text) || !after.has(text)).map(({ text }) => text),
  );
  const properties = new Set(
    all.flatMap(({ text, defines }) => (defines && kept.has(text) ? [defines] : [])),
  );
  for (const property of properties)
    for (const { text, defines, reads } of all)
      if (reads.includes(property)) {
        kept.add(text);
        if (defines) properties.add(defines);
      }
  const keep = (rules: readonly StyleRule[]): StyleRule[] => rules.filter(({ text }) => kept.has(text));
  return [keep(base), keep(head)];
}

/**
 * The rules that can apply to a page. `scanned` holds the class names Tailwind found in the app's
 * source: a class outside it comes from elsewhere, so a rule never waits for one.
 */
export function applicableRules(
  rules: readonly StyleRule[],
  use: StyleUse,
  scanned: ReadonlySet<string>,
): string[] {
  const spelled = new Set(use.classes);
  const applies = ({ classes }: StyleRule): boolean =>
    classes.some((needed) => needed.every((name) => spelled.has(name) || !scanned.has(name)));
  const matching = rules.filter(applies);
  const read = new Set<string>();
  const pending = [
    ...use.variables,
    ...matching.filter((rule) => !rule.defines).flatMap((rule) => rule.reads),
  ];
  const definitions = Map.groupBy(
    matching.filter((rule) => rule.defines !== undefined),
    (rule) => rule.defines ?? '',
  );
  for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
    if (read.has(name)) continue;
    read.add(name);
    // Code that joins a name from parts spells only its start.
    if (name.endsWith('-'))
      pending.push(...[...definitions.keys()].filter((other) => other.startsWith(name)));
    for (const definition of definitions.get(name) ?? []) pending.push(...definition.reads);
  }
  return matching.filter(({ defines }) => defines === undefined || read.has(defines)).map(({ text }) => text);
}
