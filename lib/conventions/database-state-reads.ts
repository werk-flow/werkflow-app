import {
  type DatabaseFunction,
  insideParentheses,
  openBlocks,
  outerLevel,
  outsideQuotes,
  splitTopLevel,
} from './database-functions';
import {
  isQueryName,
  locksTable,
  NOT_AN_ALIAS,
  SHARE_OR_STRONGER,
  statementAt,
  UPDATE,
} from './database-function-races';
import type { SqlCase } from './sql-reasons';

// The scan behind the state rule of database-function-races.test.ts: a decision
// on a row's state holds a lock on the row, or its write compares that state.
// It does not see a state in dynamic SQL or behind a view (enforcement-ladder-backlog.md).

// A scalar state column, or a state field of a selected record, used in a later decision.
const STATE_NAME = String.raw`(?:[a-z_][a-z_0-9]*_)?(?:status|state)`;
const STATE_COLUMN = new RegExp(`^${STATE_NAME}$`);
const STATE_WRITE = new RegExp(
  `${UPDATE.source}|\\b(?:insert\\s+into|delete\\s+from)\\s+(?:public\\.)?[a-z_][a-z_0-9]*\\b`,
);
function stateReadAlias(read: string, table: string): string {
  const alias = new RegExp(String.raw`\bfrom\s+(?:public\.)?${table}\s+(?:as\s+)?([a-z_][a-z_0-9]*)`).exec(
    read,
  )?.[1];
  return alias && !NOT_AN_ALIAS.test(alias) ? alias : table;
}
/** The state column of the row named `alias` that the text uses, qualified or bare. */
function stateIn(text: string, alias: string): string | undefined {
  const field = new RegExp(String.raw`(?:\b${alias}\.|(?<![a-z_0-9.]))(${STATE_NAME})\b(?!\s*\()`);
  return field.exec(text)?.[1];
}
type StateRead = {
  index: number;
  text: string;
  selection: string;
  table: string;
  /** The variables that receive the selection. */
  targets: readonly string[];
  /** The variable receives the column's own value, not one that `coalesce` or another call may replace. */
  isPlain: boolean;
  /** Where the table's name stands: one name is one read, however many queries wrap it. */
  source: number;
  /** What the variables receive: one that names its own variable may keep the old value. */
  value: string;
};

// A table, with or without `public.`; another schema's table and a function are none.
const TABLE = String.raw`(?:public\.)?([a-z_][a-z_0-9]*)(?![a-z_0-9.]|\s*\()`;
const FIRST_TABLE = new RegExp(String.raw`^\s*${TABLE}`);
const SELECT_INTO = new RegExp(
  String.raw`\bselect\s+([^;]*?)\s+into\s+(?:strict\s+)?([^;]*?)\s+from\s+${TABLE}[^;]*`,
  'g',
);
// The same read with its variables last: `select status from public.jobs where … into v_status`.
const SELECT_INTO_LAST = new RegExp(
  String.raw`\bselect\s+((?:(?!\bfrom\b|\binto\b)[^;])*?)\s+from\s+${TABLE}(?:(?!\binto\b)[^;])*(?<!\binsert\s+)\binto\s+(?:strict\s+)?([a-z_0-9, .]+?)\s*(?=;|$|\bwhere\b|\bfor\b)[^;]*`,
  'g',
);
/** `v_status := …`, `v_status = …` or `v_status text := …` at the start of a statement or declaration. */
const ASSIGNMENT =
  /(?:^|\b(?:begin|then|else|loop|declare)\b)\s*(?!(?:begin|case|declare|delete|else|elsif|for|if|insert|perform|raise|return|select|then|update|when|where|while|with)\b)([a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)?)(?:\s+constant)?(?:\s+[a-z_][a-z_0-9.%]*(?:\([^)]*\))?)?\s*(?::=|=|\bdefault\b)/g;

type Source = { selection: string; table: string; at: number };
/** The first table a query reads at its own depth, or the one inside its derived table; `at` is its name's place. */
function tableReadBy(query: string): Source | undefined {
  const [opening] = /^\s*select\b[^;]*?(?<!\bdistinct)\s+from\b/.exec(outerLevel(query)) ?? [];
  if (!opening) return undefined;
  const rest = query.slice(opening.length);
  const found = FIRST_TABLE.exec(rest);
  const derived = /^\s*(?:lateral\s*)?\(/.exec(rest)?.[0].length;
  const inner = derived ? tableReadBy(insideParentheses(rest, derived)) : undefined;
  if (!found?.[1] && !inner) return undefined;
  const at = opening.length + (inner && derived ? derived + inner.at : (found?.[0].length ?? 0));
  return {
    selection: query.slice(0, inner ? at : opening.length).replace(/^\s*select\b|\bfrom\s*$/g, ''),
    table: inner?.table ?? found?.[1] ?? '',
    at,
  };
}

/** The subqueries of an expression that read a table, each with the text before it. */
function subqueries(expression: string): (Source & { index: number; text: string; before: string })[] {
  return [...expression.matchAll(/\(\s*(?=select\b)/g)].flatMap((open) => {
    const index = open.index + 1;
    const text = insideParentheses(expression, index);
    const source = tableReadBy(text);
    return source
      ? [{ ...source, at: index + source.at, index, text, before: expression.slice(0, open.index) }]
      : [];
  });
}

/** Reads that an assignment takes from a subquery: `v_status := coalesce((select status …), 'offen')`. */
function assignedReads(code: string): StateRead[] {
  let start = 0;
  return code.split(';').flatMap((statement) => {
    const offset = start;
    start += statement.length + 1;
    return [...statement.matchAll(ASSIGNMENT)].flatMap((assignment) => {
      const from = assignment.index + assignment[0].length;
      const value = statement.slice(from);
      return subqueries(value).map(({ index, text, selection, table, at, before }) => ({
        index: offset + from + index,
        text,
        selection,
        table,
        targets: [assignment[1] ?? ''],
        isPlain: before.trim() === '',
        source: offset + from + at,
        value,
      }));
    });
  });
}

const intoRead = (
  index: number,
  text: string,
  selection: string,
  table: string,
  targets: string,
): StateRead => ({
  index,
  text,
  selection,
  table,
  targets: splitTopLevel(targets),
  isPlain: true,
  source: index,
  value: selection,
});

/** Every read of a table's columns into variables. */
function readsIntoVariables(code: string): StateRead[] {
  const into = [...code.matchAll(SELECT_INTO)].map((match) => {
    const [text, selection = '', targets = '', table = ''] = match;
    return intoRead(match.index, text, selection, table, targets);
  });
  const intoLast = [...code.matchAll(SELECT_INTO_LAST)].map((match) => {
    const [text, selection = '', table = '', targets = ''] = match;
    return intoRead(match.index, text, selection, table, targets);
  });
  return [...into, ...intoLast, ...assignedReads(code)].filter(
    ({ text, table }) => text.includes(`public.${table}`) || !isQueryName(text, table),
  );
}

type SelectedState = { reference: string; column: string; variable: string; isPlain: boolean };
/** References to state columns of the first table, paired with the variables receiving them. */
function selectedStates(read: StateRead, tail: string): SelectedState[] {
  const alias = stateReadAlias(read.text, read.table);
  return splitTopLevel(read.selection).flatMap((column, index) => {
    const variable = read.targets[index];
    if (!variable || !/^[a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)?$/.test(variable)) return [];
    const reference = String.raw`\b${variable.replace('.', String.raw`\.`)}\b`;
    const [, qualifier, name = ''] =
      /^\s*(?:([a-z_][a-z_0-9]*)\.)?([a-z_][a-z_0-9]*|\*)\s*$/.exec(column) ?? [];
    if (name === '*' && (!qualifier || qualifier === alias))
      return [...tail.matchAll(new RegExp(String.raw`\b${variable}\.(${STATE_NAME})\b`, 'g'))].map(
        ([, field = '']) => ({
          reference: String.raw`\b${variable}\.${field}\b`,
          column: field,
          variable,
          isPlain: read.isPlain,
        }),
      );
    if (name) {
      return STATE_COLUMN.test(name) && (!qualifier || qualifier === alias)
        ? [{ reference, column: name, variable, isPlain: read.isPlain }]
        : [];
    }
    // An expression over the state decides like the state, but no write can compare it.
    const used = stateIn(column, alias);
    return used ? [{ reference, column: used, variable, isPlain: false }] : [];
  });
}
/** The outer predicate only. A subquery cannot supply the outer write's comparison. */
function statePredicate(statement: string): string | undefined {
  return outerLevel(statement)
    .split(/\bwhere\b/)[1]
    ?.split(/\b(?:for|into|returning|order|group|limit|offset|then)\b/)[0]
    ?.trim();
}
/** The outer predicate's terms, with the table's qualifier removed and spaces dropped. */
function selectorTerms(statement: string, qualifier: string): string[] {
  return (statePredicate(statement) ?? '')
    .replace(new RegExp(String.raw`\b${qualifier}\.`, 'g'), '')
    .split(/\band\b/)
    .map((term) => term.replace(/\s+/g, ''));
}
const STATE_SELECTOR = /^(?:id|organization_id)=[a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)?$/;
/** Plain id selectors, optionally narrowed by organization, on one source: another can empty the lock. */
function stateRowsCovered(lock: string, read: string, table: string): boolean {
  if (/\b(?:limit|offset|skip|union)\b/.test(lock)) return false;
  const source = outerLevel(lock)
    .split(/\bfrom\b/)[1]
    ?.split(/\b(?:where|for|order|group)\b/)[0]
    ?.trim();
  if (!new RegExp(String.raw`^(?:public\.)?${table}(?:\s+(?:as\s+)?[a-z_][a-z_0-9]*)?$`).test(source ?? ''))
    return false;
  const terms = (statement: string): string[] => selectorTerms(statement, stateReadAlias(statement, table));
  const held = terms(lock);
  const decided = terms(read.slice(read.search(/\bselect\b/)));
  const keyed = !/\bor\b/.test(read) && held.some((term) => term.startsWith('id='));
  return keyed && held.every((term) => STATE_SELECTOR.test(term) && decided.includes(term));
}
/** A later same-table write compares the state with the exact value it read, on the plain id it read. */
function stateComparedOnWrite(tail: string, read: string, table: string, state: SelectedState): boolean {
  const readIds = selectorTerms(read, stateReadAlias(read, table)).filter(
    (term) => term.startsWith('id=') && STATE_SELECTOR.test(term),
  );
  const write = new RegExp(String.raw`\b(?:update|delete\s+from)\s+(?:public\.)?${table}\b[^;]*`, 'g');
  const writes = [...tail.matchAll(STATE_WRITE_GLOBAL)];
  // One guarded write cannot make a second, unguarded write safe.
  return (
    writes.length > 0 &&
    writes.every((item) => {
      write.lastIndex = 0;
      const statement = write.exec(statementAt(tail, item.index))?.[0];
      const where = statement ? statePredicate(statement) : undefined;
      const target = new RegExp(
        String.raw`^(?:update|delete\s+from)\s+(?:public\.)?${table}\b(?:\s+(?:as\s+)?([a-z_][a-z_0-9]*))?`,
      ).exec(statement ?? '')?.[1];
      const alias = target && !NOT_AN_ALIAS.test(target) ? target : table;
      return (
        !!where &&
        !/\b(?:or|case)\b/.test(where) &&
        selectorTerms(statement ?? '', alias).some((term) => readIds.includes(term)) &&
        new RegExp(
          String.raw`(?:^|\band)\s*(?:${alias}\.)?${state.column}\s*=\s*${state.reference}(?=\s*(?:and\b|returning\b|$))`,
        ).test(where)
      );
    })
  );
}
const STATE_WRITE_GLOBAL = new RegExp(STATE_WRITE.source, 'g');
/** A lock on the table, named with or without its schema: `stateRowsCovered` then proves the row. */
const locksState = (statement: string, table: string): boolean =>
  locksTable(statement, table, SHARE_OR_STRONGER, String.raw`(?:public\.|(?:from|join|only)\s+)`);
/** A top-level lock before the read protects the state, even when that read has no lock clause. */
function stateLockedBefore(code: string, index: number, table: string, read: string): boolean {
  let start = 0;
  return code
    .slice(0, index)
    .split(';')
    .some((statement) => {
      const locked =
        openBlocks(code.slice(0, start) + statement.slice(0, statement.search(/\b(?:select|perform)\b/))) ===
          0 &&
        locksState(statement, table) &&
        stateRowsCovered(statement, read, table);
      start += statement.length + 1;
      return locked;
    });
}
/** A lock clause of the read, or an earlier lock, holds the row whose state it reads. */
function isLocked(
  code: string,
  { index, text, table }: Pick<StateRead, 'index' | 'text' | 'table'>,
): boolean {
  // A skipped row leaves the state null, and the later write waits for that row and writes.
  const lockedHere = locksState(text, table) && !/\bskip\s+locked\b/.test(text);
  return lockedHere || stateLockedBefore(code, index, table, text);
}

/** Whether the later read always runs and leaves nothing of the variable's old value. */
const surelyReplaces = ({ value }: StateRead, variable: string, before: string): boolean =>
  openBlocks(before) === 0 &&
  !/\bexception\s+when\b/.test(before) &&
  !new RegExp(String.raw`(?<![a-z_0-9.])${variable.replace('.', String.raw`\.`)}\b`).test(value);

/** Whether a branch depends on a state the read took, with no write that compares the same state. */
function decidesOnRead(fn: DatabaseFunction, code: string, read: StateRead): boolean {
  const end = read.index + read.text.length;
  const after = code.slice(end);
  if (!STATE_WRITE.test(after) && !fn.isTrigger) return false;
  return selectedStates(read, after).some((state) => {
    const rereads = readsIntoVariables(after).filter((next) => next.targets.includes(state.variable));
    const replaced = rereads
      .toSorted((left, right) => left.index - right.index)
      .find((next) => surelyReplaces(next, state.variable, code.slice(0, end + next.index)));
    const tail = after.slice(0, replaced?.index);
    const decided = [...tail.matchAll(/\b(?:if|elsif|when)\b([^;]*?)\bthen\b/g)].some((condition) =>
      new RegExp(state.reference).test(condition[1] ?? ''),
    );
    const simpleCase = new RegExp(String.raw`\bcase\s+${state.reference}\s+when\b`).test(tail);
    if (!decided && !simpleCase) return false;
    return (
      fn.isTrigger ||
      !state.isPlain ||
      rereads.some((next) => STATE_WRITE.test(after.slice(next.index))) ||
      !stateComparedOnWrite(after, read.text, read.table, state)
    );
  });
}

/** Conditions that read the state themselves: `if exists (select 1 … status …)`, `if (select status …) = 'x'`. */
function readsInConditions(fn: DatabaseFunction, code: string): (StateRead & { isExists: boolean })[] {
  return [...code.matchAll(/\b(?:if|elsif)\b([^;]*?)\bthen\b/g)].flatMap((condition) => {
    if (!fn.isTrigger && !STATE_WRITE.test(code.slice(condition.index + condition[0].length))) return [];
    const from = condition.index + condition[0].indexOf(condition[1] ?? '');
    const opensWithExists = /^\s*(?:not\s+)?exists\s*\(/.test(condition[1] ?? '');
    return subqueries(condition[1] ?? '').flatMap(({ index, text, selection, table, at, before }) => {
      // An EXISTS behind another term is no case: most of what it asks about is history that never changes.
      if (!opensWithExists && /\bexists\s*$/.test(before)) return [];
      if (!text.includes(`public.${table}`) && isQueryName(code, table)) return [];
      if (!stateIn(opensWithExists ? text : selection, stateReadAlias(text, table))) return [];
      return [
        {
          index: from + index,
          text,
          selection,
          table,
          targets: [],
          isPlain: false,
          source: from + at,
          value: '',
          isExists: opensWithExists,
        },
      ];
    });
  });
}

/** State-dependent writes and trigger guards whose state read has no protecting lock, by `signature::table`. */
export function unlockedStateDecisions(functions: readonly DatabaseFunction[]): SqlCase[] {
  return functions.flatMap((fn) => {
    const code = outsideQuotes(fn.body);
    const found = [
      ...readsIntoVariables(code)
        .filter((read) => !isLocked(code, read) && decidesOnRead(fn, code, read))
        .map((read) => ({ ...read, problem: `reads ${read.table} state before its lock` })),
      // EXISTS locks only rows that already match its predicate, and misses a row whose uncommitted
      // update would make it match (app#539), so only an earlier lock protects it.
      ...readsInConditions(fn, code)
        .filter((read) =>
          read.isExists ? !stateLockedBefore(code, read.index, read.table, read.text) : !isLocked(code, read),
        )
        .map((read) => ({
          ...read,
          problem: `checks ${read.table} state in ${read.isExists ? 'EXISTS' : 'a condition'} before its lock`,
        })),
    ];
    // A derived table and the query around it name the same read; the outer one stands first.
    const reads = found.filter(
      ({ source }, index) => found.findIndex((other) => other.source === source) === index,
    );
    return reads.map(({ index, table, problem }) => ({
      fn,
      key: `${fn.signature}::${table}`,
      at: index,
      problem,
    }));
  });
}
