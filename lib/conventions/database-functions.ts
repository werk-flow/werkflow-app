// check:changed scans supabase/migrations/*.sql
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Reason, readReason } from './call-reasons';
import { repositoryRoot } from './product-sources';

/** The rules whose exceptions state their reason in the migration (sql-reasons.ts). */
const SQL_REASON_RULES = ['member-read', 'retry-key', 'state-read', 'version-bump'] as const;
export type SqlReasonRule = (typeof SQL_REASON_RULES)[number];

/** A `-- <rule>: <reason> — <why>` comment line of a function definition. */
export type SqlReason = Reason & {
  rule: SqlReasonRule;
  /** Its line in the migration, 1-based. */
  line: number;
  /** Where it stands in `DatabaseFunction.body`; null directly above the `create function`. */
  at: number | null;
};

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
  /** The migration file that defines it, or that last changed its volatility. */
  file: string;
  /** The reasons in this definition. A later definition carries its own. */
  reasons: readonly SqlReason[];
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

type CommentLine = { start: number; end: number };

/**
 * The SQL without `--` and block comments; quoted identifiers, string literals
 * and dollar-quoted bodies kept. `mark` may leave a mark for a `--` comment of
 * a statement or of a body; one inside a quote of a body is text, not a comment.
 */
export function withoutComments(
  sql: string,
  mark: (comment: CommentLine) => string = () => '',
  offset = 0,
  depth = 0,
): string {
  let result = '';
  let index = 0;
  while (index < sql.length) {
    const rest = sql.slice(index);
    const dollar = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest);
    if (rest.startsWith('--')) {
      const newline = sql.indexOf('\n', index);
      const end = newline < 0 ? sql.length : newline;
      if (depth < 2) result += mark({ start: offset + index, end: offset + end });
      index = end;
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
      const from = index + dollar[0].length;
      result += `${dollar[0]}${withoutComments(sql.slice(from, end), mark, offset + from, depth + 1)}${dollar[0]}`;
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

export type Statement = { start: number; end: number; text: string };

/**
 * The statements of a body whose quotes are blanked (`outsideQuotes`). Each ends at its `;`, or at the
 * `then`, `else`, `loop`, `begin` or `declare` that opens the next one: a condition and a loop's header are
 * statements of their own. The `then` and `else` of a `case` expression, which stands inside a statement
 * and closes with a bare `end`, open none.
 */
export function statementsOf(code: string): Statement[] {
  const statements: Statement[] = [];
  let start = 0;
  let expressions = 0;
  const close = (end: number, next: number): void => {
    statements.push({ start, end, text: code.slice(start, end) });
    start = next;
    expressions = 0;
  };
  for (const { 0: token, index } of code.matchAll(
    /;|\bend\s+(?:if|case)\b|\b(?:end|case|then|else|loop|begin|declare)\b/g,
  )) {
    if (token === 'case') expressions += code.slice(start, index).trim() === '' ? 0 : 1;
    else if (token === 'end') expressions = Math.max(0, expressions - 1);
    else if (token === ';' || (expressions === 0 && !token.startsWith('end')))
      close(index, index + token.length);
  }
  close(code.length, code.length);
  return statements;
}

/** The statement that holds the offset. */
export function statementAt(code: string, at: number): Statement {
  return (
    statementsOf(code).find(({ end }) => at < end) ?? { start: at, end: code.length, text: code.slice(at) }
  );
}

/**
 * The parts of each block that has an exception handler: from `begin` to `exception when`, and each handler.
 * When a statement fails, the locks of its part are gone, and a handler may never run.
 */
export function handledParts(code: string): { start: number; end: number }[] {
  const parts: { start: number; end: number }[] = [];
  const open: { start: number; isHandled: boolean }[] = [];
  for (const { 0: token, index } of code.matchAll(
    /\bend\s+(?:if|loop)\b|\bend(?:\s+case)?\b|\b(?:exception|exit|continue)\s+when\b|\b(?:begin|case|when)\b/g,
  )) {
    const block = open.at(-1);
    if (/^(?:begin|case)$/.test(token)) open.push({ start: index, isHandled: false });
    else if (block && (token.startsWith('exception') || (token === 'when' && block.isHandled))) {
      parts.push({ start: block.start, end: index });
      open.splice(-1, 1, { start: index, isHandled: true });
    } else if (/^end(?:\s+case)?$/.test(token)) {
      if (block?.isHandled) parts.push({ start: block.start, end: index });
      open.pop();
    }
  }
  return parts;
}

/** The arms of a `union`, `except` or `intersect` at the query's own depth; any other query is one arm. */
export function armsOf(query: string): { index: number; text: string }[] {
  const operators = [
    ...outerLevel(query).matchAll(/\b(?:union|except|intersect)\b(?:\s+(?:all|distinct)\b)?/g),
  ];
  if (operators.length === 0) return [{ index: 0, text: query }];
  const starts = [0, ...operators.map((operator) => operator.index + operator[0].length)];
  return starts.flatMap((start, arm) => {
    const text = query.slice(start, operators[arm]?.index);
    const open = /^\s*\(/.exec(text)?.[0].length;
    if (!open) return [{ index: start, text }];
    return armsOf(insideParentheses(text, open)).map((inner) => ({
      index: start + open + inner.index,
      text: inner.text,
    }));
  });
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

/** The query at the offset and those around it: every parenthesized part that does not hold it is blanked. */
export function queriesAround(statement: string, at: number): string {
  const open: number[] = [];
  let result = statement;
  for (const { 0: token, index } of statement.matchAll(/[()]/g)) {
    if (token === '(') open.push(index);
    else {
      const start = open.pop() ?? index;
      if (at <= start || index < at)
        result = result.slice(0, start) + ' '.repeat(index + 1 - start) + result.slice(index + 1);
    }
  }
  return result;
}

/** The end of the outermost loop around the offset, whose body may run again; outside every loop the offset. */
export function loopEnd(code: string, at: number): number {
  let depth = 0;
  for (const { 0: token, index } of code.matchAll(/\bend\s+loop\b|\bloop\b/g)) {
    if (index >= at && depth === 0) return at;
    depth += token === 'loop' ? 1 : -1;
    if (index >= at && depth === 0) return index;
  }
  return at;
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

/** Stands for a reason comment while the SQL around it is normalized. */
const MARK = '\uE000';

type MarkedReason = Omit<SqlReason, 'at'> & { position: number };

const withoutIdentifierQuotes = (sql: string): string => sql.replace(/"([a-z_][a-z_0-9]*)"/g, '$1');

/**
 * The reason a comment states, when it has its line to itself and the next
 * line that is no comment holds the code it stands above.
 */
function reasonOf(raw: string, { start, end }: CommentLine): Omit<MarkedReason, 'position'> | null {
  const before = raw.slice(raw.lastIndexOf('\n', start) + 1, start);
  if (before.trim() !== '' || !/^\n(?:[ \t]*--[^\n]*\n)*[ \t]*[^\s-]/.test(raw.slice(end))) return null;
  for (const rule of SQL_REASON_RULES) {
    const reason = readReason(raw.slice(start + '--'.length, end), rule);
    if (reason) return { ...reason, rule, line: raw.slice(0, start).split('\n').length };
  }
  return null;
}

/** The migration in lower case, without comments and simple identifier quotes, and where its reasons stood. */
function withReasonMarks(raw: string): { sql: string; reasons: MarkedReason[] } {
  const found: Omit<MarkedReason, 'position'>[] = [];
  const marked = withoutComments(raw, (comment) => {
    const reason = reasonOf(raw, comment);
    if (!reason) return '';
    found.push(reason);
    return MARK;
  })
    .toLowerCase()
    .replace(
      /"([a-z_][a-z_0-9]*)"|'(?:[^']|'')*'|(\$(?:[a-z_][a-z0-9_]*)?\$)[\s\S]*?\2/g,
      (quoted: string, identifier: string | undefined) => identifier ?? quoted,
    );
  if (found.length === 0) return { sql: marked, reasons: [] };
  const parts = marked.split(MARK);
  let position = 0;
  const reasons = found.map((reason, index) => {
    position += parts[index]?.length ?? 0;
    return { ...reason, position };
  });
  return { sql: parts.join(''), reasons };
}

/** The lines of a migration's reason comments that belong to no function it defines, such as one above a `drop`. */
export function strayReasons(migrations: readonly Migration[]): string[] {
  return migrations.flatMap(({ file, sql }) => {
    const opening = new RegExp(`^.*--\\s*(?:${SQL_REASON_RULES.join('|')}):`);
    if (!SQL_REASON_RULES.some((rule) => sql.includes(`${rule}:`))) return [];
    const placed = new Set(
      latestDatabaseFunctions([{ file, sql }]).flatMap(({ reasons }) => reasons.map(({ line }) => line)),
    );
    return sql
      .split('\n')
      .flatMap((line, index) =>
        opening.test(line) && !placed.has(index + 1) ? [`${file}:${index + 1}`] : [],
      );
  });
}

/**
 * The latest definition of every function in `public` and `app_private` that
 * no later migration drops, keyed by schema, name and parameter types.
 */
export function latestDatabaseFunctions(migrations: readonly Migration[]): DatabaseFunction[] {
  const functions = new Map<string, DatabaseFunction>();
  for (const { file, sql: raw } of migrations) {
    const { sql, reasons: marked } = withReasonMarks(raw);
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
        const isReadOnly = volatility ? volatility !== 'volatile' : found.isReadOnly;
        // Its reasons were judged for the other volatility, so they no longer count.
        const existing =
          isReadOnly === found.isReadOnly ? found : { ...found, isReadOnly, file, reasons: [] };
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
      const bodyStart = start + tag.index + tag.tag.length;
      // The attributes stand before the body, or after it in the same statement.
      const attributes = `${after.slice(list.length, tag.index)} ${after.slice(close < 0 ? after.length : close).split(';')[0] ?? ''}`;
      functions.set(signature, {
        signature,
        name,
        parameters: (declarations ?? []).flatMap((item) => (item.name ? [item.name] : [])),
        isTrigger: /\breturns\s+trigger\b/.test(after.slice(list.length, tag.index)),
        isReadOnly: /(?<![.\w])(?:stable|immutable)\b/.test(outsideQuotes(attributes)),
        body: withoutIdentifierQuotes(quotedBody),
        quotedBody,
        file,
        reasons: marked.flatMap(({ position, ...reason }): SqlReason[] => {
          const within = position - bodyStart;
          if (within >= 0 && within <= quotedBody.length)
            return [{ ...reason, at: withoutIdentifierQuotes(quotedBody.slice(0, within)).length }];
          const above = position <= match.index && sql.slice(position, match.index).trim() === '';
          return above ? [{ ...reason, at: null }] : [];
        }),
      });
    }
  }
  return [...functions.values()];
}
