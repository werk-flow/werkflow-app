// Which rules of the compiled stylesheet can apply to a page, and which of them changed (contract-styles.ts).
import { expect, test } from 'bun:test';
import { applicableRules, changedRules, classReader, readStylesheet, requiredNames } from './contract-styles';

const BASE = `
@property --shadow { syntax: '*'; inherits: false; }
@layer theme { :root { --brand: red; --unused: 1px; --size: 4px; --gap: calc(var(--size) * 2); } }
@layer base { button { cursor: pointer; } }
@layer utilities {
  .bg-brand { background: var(--brand); }
  .gap-2 { gap: var(--gap); }
  .md\\:p-1\\.5 { @media (min-width: 48rem) { padding: 6px; } }
  .group:hover .shown { display: block; }
  .legacy { color: blue; }
}`;
const SCANNED = new Set(['bg-brand', 'gap-2', 'md:p-1.5', 'group', 'shown']);

/** Whether a page that spells `classes` looks different after the stylesheet became `head`. */
function differs(head: string, classes: string[], variables: string[] = []): boolean {
  const [before, after] = changedRules(readStylesheet(BASE), readStylesheet(head));
  const applied = (rules: typeof before): string =>
    applicableRules(rules, { classes, variables }, SCANNED).join('\n');
  return applied(before) !== applied(after);
}

test('a changed utility counts for the pages that spell its classes', () => {
  const head = BASE.replace('padding: 6px', 'padding: 7px');
  expect(differs(head, ['md:p-1.5'])).toBe(true);
  expect(differs(head, ['bg-brand', 'gap-2'])).toBe(false);
});

test('a rule that needs two classes counts only where both are spelled', () => {
  const head = BASE.replace('display: block', 'display: flex');
  expect(differs(head, ['group', 'shown'])).toBe(true);
  expect(differs(head, ['group'])).toBe(false);
});

test('a changed token counts where an applying rule or the code reads it, through other tokens too', () => {
  const brand = BASE.replace('--brand: red', '--brand: green');
  expect(differs(brand, ['bg-brand'])).toBe(true);
  expect(differs(brand, ['gap-2'])).toBe(false);
  expect(differs(brand, [], ['--brand'])).toBe(true);
  expect(differs(brand, [], ['--br-'])).toBe(false);
  expect(differs(BASE.replace('--size: 4px', '--size: 5px'), ['gap-2'])).toBe(true);
  expect(differs(BASE.replace('--unused: 1px', '--unused: 2px'), ['bg-brand', 'gap-2'])).toBe(false);
});

test('a rule without a class, or with one Tailwind did not find in the source, counts for every page', () => {
  expect(differs(BASE.replace('cursor: pointer', 'cursor: default'), [])).toBe(true);
  expect(differs(BASE.replace('color: blue', 'color: navy'), [])).toBe(true);
});

test('common rules in another order count for the pages they apply to', () => {
  const [brand, gap] = ['.bg-brand { background: var(--brand); }', '.gap-2 { gap: var(--gap); }'];
  const head = BASE.replace(brand, 'SWAP').replace(gap, brand).replace('SWAP', gap);
  expect(differs(head, ['bg-brand', 'gap-2'])).toBe(true);
  expect(differs(BASE, ['bg-brand', 'gap-2'])).toBe(false);
});

test('a property defined beside a nested rule that defines it too counts in the order the two stand', () => {
  const [plain, nested] = ['--accent: red;', '@media (min-width: 48rem) { --accent: blue; }'];
  const sheet = (body: string) => readStylesheet(`:root { ${body} } .bg-brand { color: var(--accent); }`);
  const [before, after] = changedRules(sheet(`${plain} ${nested}`), sheet(`${nested} ${plain}`));
  const applied = (rules: typeof before): string[] =>
    applicableRules(rules, { classes: ['bg-brand'], variables: [] }, SCANNED);
  expect(applied(before)).not.toEqual(applied(after));
});

test('a property defined beside a nested rule still counts only for the pages that read it', () => {
  const sheet = (color: string) =>
    readStylesheet(
      `:root { --accent: ${color}; --brand: red; @media (min-width: 48rem) { --brand: blue; } }
       .bg-brand { color: var(--brand); }`,
    );
  const [before, after] = changedRules(sheet('red'), sheet('green'));
  const applied = (rules: typeof before, variables: string[]): string[] =>
    applicableRules(rules, { classes: ['bg-brand'], variables }, SCANNED);
  expect(applied(before, [])).toEqual(applied(after, []));
  expect(applied(before, ['--accent'])).not.toEqual(applied(after, ['--accent']));
});

test('a layer that a rule names inside itself counts in the order of the layers', () => {
  const sheet = (first: string, second: string) =>
    readStylesheet(`button { @layer ${first} { color: red; } } @layer ${second} { a { color: blue; } }`)[0];
  expect(sheet('one', 'two')?.text).toBe('@layer one, two');
});

test('the order in which different custom properties are defined counts for no page', () => {
  const [brand, size] = ['--brand: red;', '--size: 4px;'];
  const swapped = BASE.replace(brand, 'SWAP').replace(size, brand).replace('SWAP', size);
  const registered = `@property --brand { syntax: '*'; inherits: true; }\n${swapped}`;
  const later = `${swapped}\n@property --brand { syntax: '*'; inherits: true; }`;
  expect(differs(swapped, ['bg-brand', 'gap-2'])).toBe(false);
  expect(readStylesheet(registered)).toEqual(readStylesheet(later));
  const twice = BASE.replace(brand, '--brand: red; --brand: green;');
  expect(differs(twice, ['bg-brand'])).toBe(true);
});

test('a cascade layer named earlier counts for every page, for unchanged rules then win in another order', () => {
  const rule = '@layer components { .new { color: red; } }';
  expect(differs(`${BASE}${rule}`.replace('@layer theme', '@layer utilities, base;\n@layer theme'), [])).toBe(
    true,
  );
  expect(differs(BASE.replace('.legacy {', '.legacy, .old {'), [])).toBe(true);
  expect(differs(BASE.replace('padding: 6px', 'padding: 7px'), [])).toBe(false);
});

test('a file spells a class as a word, inside a string and inside an arbitrary value', () => {
  const css = `.a { color: red } .md\\:p-1\\.5 { color: red } .before\\:content-\\[\\'x\\'\\] { color: red }`;
  const names = requiredNames(readStylesheet(css));
  expect([...names]).toEqual(['a', 'md:p-1.5', "before:content-['x']"]);
  const read = classReader(names);
  expect(read(`cn("md:p-1.5 b", open && 'a')`).toSorted()).toEqual(['a', 'md:p-1.5']);
  expect(read(`<i className="before:content-['x'] alpha" />`)).toEqual(["before:content-['x']"]);
});
