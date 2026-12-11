// check:changed scans supabase/migrations/*.sql
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repositoryRoot } from './product-sources';

/** One function as its latest committed migration defines it. */
export type DatabaseFunction = {
  /** `schema.name(type, …)`, the identity a drop names. */
  signature: string;
  /** `schema.name`. */
  name: string;
  /** Input parameter names, lower case, in order; INOUT counts, OUT does not. */
  parameters: readonly string[];
  /** A trigger function acts on the row its statement changes and takes no parameters. */
  isTrigger: boolean;
  /** Declared `stable` or `immutable`: it may read, but neither write nor lock a row. */
  isReadOnly: boolean;
  /** The body between its dollar quotes, lower case, comments and simple identifier quotes removed. */
  body: string;
  /** The same body with quoted identifiers preserved for keyword-sensitive checks. */
  quotedBody: string;
  /** The migration file that defines it. */
  file: string;
};

export type Migration = { file: string; sql: string };

/** Committed migrations in the order `supabase db push` applies them. */
export function committedMigrations(): Migration[] {
  const directory = join(repositoryRoot, 'supabase/migrations');
  return readdirSync(directory)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => ({
      file: `supabase/migrations/${file}`,
      sql: readFileSync(join(directory, file), 'utf8'),
    }));
}

/** The SQL without `--` and block comments; quoted identifiers, string literals and dollar-quoted bodies kept. */
export function withoutComments(sql: string): string {
  let result = '';
  let index = 0;
  while (index < sql.length) {
    const rest = sql.slice(index);
    const dollar = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest);
    if (rest.startsWith('--')) {
      const newline = sql.indexOf('\n', index);
      index = newline < 0 ? sql.length : newline;
    } else if (rest.startsWith('/*')) {
      const close = sql.indexOf('*/', index + 2);
      index = close < 0 ? sql.length : close + 2;
      result += ' ';
    } else if (rest.startsWith("'") || rest.startsWith('"')) {
      const close = /^'(?:[^']|'')*'|^"(?:[^"]|"")*"/.exec(rest);
      const literal = close ? close[0] : rest;
      result += literal;
      index += literal.length;
    } else if (dollar) {
      // A body: keep its tags, strip comments inside it.
      const close = sql.indexOf(dollar[0], index + dollar[0].length);
      const end = close < 0 ? sql.length : close;
      result += `${dollar[0]}${withoutComments(sql.slice(index + dollar[0].length, end))}${dollar[0]}`;
      index = end + dollar[0].length;
    } else {
      result += sql[index];
      index += 1;
    }
  }
  return result;
}

/** The SQL with every quoted identifier, string literal and dollar-quoted body blanked, offsets kept. */
export function outsideQuotes(sql: string): string {
  return sql.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|(\$(?:[a-z_][a-z0-9_]*)?\$)[\s\S]*?\1/gi, (quoted) =>
    quoted.replace(/[^\n]/g, ' '),
  );
}

/** The text up to the parenthesis that closes the one before `start`; one inside quotes counts for nothing. */
export function insideParentheses(text: string, start: number): string {
  const code = outsideQuotes(text);
  let depth = 1;
  for (let index = start; index < code.length; index += 1) {
    if (code[index] === '(') depth += 1;
    if (code[index] === ')') depth -= 1;
    if (depth === 0) return text.slice(start, index);
  }
  return text.slice(start);
}

/** The `if`, `case` and loop blocks still open at the end of `code`: a statement inside one may not run. */
export function openBlocks(code: string): number {
  const count = (pattern: RegExp): number => code.match(pattern)?.length ?? 0;
  // `end if` and `end loop` each hold the word they close. A `case` statement opens a statement and
  // closes with `end case`; a `case` expression inside a statement closes with a bare `end`.
  return (
    count(/\bif\b/g) -
    2 * count(/\bend\s+if\b/g) +
    count(/\bloop\b/g) -
    2 * count(/\bend\s+loop\b/g) +
    count(/(?:^|;|\bthen\b|\belse\b|\bloop\b|\bbegin\b)\s*case\b/g) -
    count(/\bend\s+case\b/g)
  );
}

/** The statement with every parenthesized part blanked: a subquery adds no outer source or term. */
export function outerLevel(statement: string): string {
  let depth = 0;
  return statement.replace(/\(|\)|[^()]+/g, (part) => {
    if (part === '(') depth += 1;
    if (part === ')') depth = Math.max(0, depth - 1);
    return part === '(' || part === ')' || depth > 0 ? ' '.repeat(part.length) : part;
  });
}

/** The comma-separated parts outside parentheses and quotes: `numeric(10,2)` and `default ','` stay whole. */
export function splitTopLevel(text: string): string[] {
  const code = outsideQuotes(text);
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let index = 0; index < code.length; index += 1) {
    if (code[index] === '(') depth += 1;
    if (code[index] === ')') depth -= 1;
    if (code[index] === ',' && depth === 0) {
      parts.push(text.slice(from, index).trim());
      from = index + 1;
    }
  }
  const last = text.slice(from).trim();
  return last ? [...parts, last] : parts;
}

const TYPE_ALIASES: Readonly<Record<string, string>> = {
  int: 'integer',
  int4: 'integer',
  int8: 'bigint',
  bool: 'boolean',
  timestamptz: 'timestamp with time zone',
  'character varying': 'varchar',
  'time without time zone': 'time',
  'timestamp without time zone': 'timestamp',
  float8: 'double precision',
};
// A first word that starts a type, so it is no parameter name.
const TYPE_START = /^(?:timestamp|time|double|character|bit|interval|setof)$/;

/** A parameter as name and normalized type; a drop names the type alone. */
function parameter(declaration: string): { name: string | null; type: string } {
  const words = declaration
    .replace(/\s+(?:default\b|=)[\s\S]*$/, '')
    .replace(/^(?:in|out|inout|variadic)\s+/, '')
    .split(/\s+/);
  const named = words.length > 1 && !TYPE_START.test(words[0] ?? '');
  const type = (named ? words.slice(1) : words).join(' ').replace(/^public\./, '');
  return { name: named ? (words[0] ?? null) : null, type: TYPE_ALIASES[type] ?? type };
}

// An unqualified name is in public, as every migration's search path has it.
const NAME = String.raw`((?:public\.|app_private\.)?[a-z_][a-z_0-9]*)`;
const EVENT = new RegExp(
  String.raw`\b(create\s+(?:or\s+replace\s+)?function|drop\s+function(?:\s+if\s+exists)?|alter\s+function)\s+${NAME}\s*(\()?`,
  'g',
);
const RENAME = /^\s*rename\s+to\s+([a-z_][a-z_0-9]*)/;
const SET_SCHEMA = /^\s*set\s+schema\s+([a-z_][a-z_0-9]*)/;
// An action word, not a name after RENAME TO, SET SCHEMA, OWNER TO or a setting's value.
const VOLATILITY = /(?<![.\w])(?<!\bto\s+)(?<!\bschema\s+)(?<![=]\s*)(volatile|stable|immutable)\b/;

/**
 * Where a definition's dollar-quoted body opens: the literal after `as`, past the
 * parameter list and within the statement, so a parameter default or the next
 * function's body is no body. Null for a `begin atomic`, `return` or string body.
 */
export function bodyTag(definition: string, listEnd: number): { index: number; tag: string } | null {
  const found = /\bas\s*(\$(?:[a-z_][a-z0-9_]*)?\$)/i.exec(definition.slice(listEnd));
  const tag = found?.[1];
  // A `;` before it ends this statement, so the quote opens a later one's body.
  if (!found || !tag || outsideQuotes(definition.slice(listEnd, listEnd + found.index)).includes(';'))
    return null;
  return { index: listEnd + found.index + found[0].length - tag.length, tag };
}

const qualified = (name: string): string => (name.includes('.') ? name : `public.${name}`);

/**
 * The latest definition of every function in `public` and `app_private` that
 * no later migration drops, keyed by schema, name and parameter types.
 */
export function latestDatabaseFunctions(migrations: readonly Migration[]): DatabaseFunction[] {
  const functions = new Map<string, DatabaseFunction>();
  for (const { file, sql: raw } of migrations) {
    const sql = withoutComments(raw)
      .toLowerCase()
      .replace(
        /"([a-z_][a-z_0-9]*)"|'(?:[^']|'')*'|(\$(?:[a-z_][a-z0-9_]*)?\$)[\s\S]*?\2/g,
        (quoted: string, identifier: string | undefined) => identifier ?? quoted,
      );
    // A statement inside a literal or a body (a comment's text, an EXECUTE) is no definition.
    for (const match of outsideQuotes(sql).matchAll(EVENT)) {
      const [whole, verb = '', unqualified = '', open] = match;
      const name = qualified(unqualified);
      const start = match.index + whole.length;
      const list = open ? insideParentheses(sql, start) : '';
      const declarations = open
        ? splitTopLevel(list)
            .filter((declaration) => !/^out\s/.test(declaration))
            .map(parameter)
        : null;
      const signature = `${name}(${(declarations ?? []).map((item) => item.type).join(', ')})`;
      if (verb.startsWith('alter')) {
        // Past the closing parenthesis when a list stands there; the statement ends at its first unquoted `;`.
        const rest = sql.slice(start + (open ? list.length + 1 : 0));
        const statement = rest.slice(0, `${outsideQuotes(rest)};`.indexOf(';'));
        const renamed = RENAME.exec(statement)?.[1];
        const schema = SET_SCHEMA.exec(statement)?.[1];
        // Without a list, the name alone picks the function when it is unique.
        const named = [...functions.values()].filter((fn) => fn.name === name);
        const found = open ? functions.get(signature) : named.length === 1 ? named[0] : undefined;
        if (!found) continue;
        // ALTER FUNCTION ... VOLATILE undoes a STABLE in its CREATE, and the reverse.
        const volatility = VOLATILITY.exec(outsideQuotes(statement))?.[1];
        const existing = volatility ? { ...found, isReadOnly: volatility !== 'volatile' } : found;
        if (!renamed && !schema) {
          functions.set(found.signature, existing);
          continue;
        }
        const [currentSchema = '', currentName = ''] = name.split('.');
        const target = `${schema ?? currentSchema}.${renamed ?? currentName}`;
        const moved = `${target}${found.signature.slice(name.length)}`;
        functions.delete(found.signature);
        functions.set(moved, { ...existing, signature: moved, name: target });
        continue;
      }
      if (verb.startsWith('drop')) {
        if (declarations) functions.delete(signature);
        else for (const key of functions.keys()) if (key.startsWith(`${name}(`)) functions.delete(key);
        continue;
      }
      const after = sql.slice(start);
      const tag = bodyTag(after, list.length);
      if (!tag) continue;
      const close = after.indexOf(tag.tag, tag.index + tag.tag.length);
      const quotedBody = after.slice(tag.index + tag.tag.length, close < 0 ? undefined : close);
      // The attributes stand before the body, or after it in the same statement.
      const attributes = `${after.slice(list.length, tag.index)} ${after.slice(close < 0 ? after.length : close).split(';')[0] ?? ''}`;
      functions.set(signature, {
        signature,
        name,
        parameters: (declarations ?? []).flatMap((item) => (item.name ? [item.name] : [])),
        isTrigger: /\breturns\s+trigger\b/.test(after.slice(list.length, tag.index)),
        isReadOnly: /(?<![.\w])(?:stable|immutable)\b/.test(outsideQuotes(attributes)),
        body: quotedBody.replace(/"([a-z_][a-z_0-9]*)"/g, '$1'),
        quotedBody,
        file,
      });
    }
  }
  return [...functions.values()];
}
