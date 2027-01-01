import {
  armsOf,
  type DatabaseFunction,
  handledParts,
  insideParentheses,
  loopEnd,
  openBlocks,
  outerLevel,
  outsideQuotes,
  queriesAround,
  splitTopLevel,
  type Statement,
  statementAt,
  statementsOf,
} from './database-functions';
import { isQueryName, NOT_AN_ALIAS, SHARE_OR_STRONGER, UPDATE } from './database-function-races';
import type { SqlCase } from './sql-reasons';

// The scan behind the state rule of database-function-races.test.ts: a decision
// on a row's state holds a lock on the row, or its write compares that state.
// It does not see a state in dynamic SQL, behind a view or of a joined table (enforcement-ladder-backlog.md).

// A scalar state column, or a state field of a selected record, used in a later decision.
const STATE_NAME = String.raw`(?:[a-z_][a-z_0-9]*_)?(?:status|state)`;
const STATE_COLUMN = new RegExp(`^${STATE_NAME}$`);
const STATE_WRITE = new RegExp(
  `${UPDATE.source}|\\b(?:insert\\s+into|delete\\s+from)\\s+(?:public\\.)?[a-z_][a-z_0-9]*\\b`,
);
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
  /** The name its query gives the table. */
  alias: string;
  /** The variables that receive the selection. */
  targets: readonly string[];
  /** The variable receives the column's own value, not one that `coalesce` or another call may replace. */
  isPlain: boolean;
  /** Where the table's name stands: one name is one read, however many queries wrap it. */
  source: number;
  /** `select … into … from public.<table>` as a statement of its own: it always sets its variables. */
  replaces: boolean;
};

// A table, with or without `public.`; another schema's table and a function are none.
const TABLE = String.raw`(?:public\.)?([a-z_][a-z_0-9]*)(?![a-z_0-9.]|\s*\()`;
const FROM_TABLE = new RegExp(String.raw`(?<!\bdistinct\s+)\bfrom\s+${TABLE}`, 'g');
/** `v_status := …`, `v_status = …` or `v_status text := …` at the start of a statement or declaration. */
const ASSIGNMENT =
  /^\s*(?!(?:case|delete|elsif|for|if|insert|perform|raise|return|select|update|when|where|while|with)\b)([a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)?)(?:\s+constant)?(?:\s+[a-z_][a-z_0-9.%]*(?:\([^)]*\))?)?\s*(?::=|=|\bdefault\b)/;

type NamedTable = { table: string; alias: string; from: number; at: number };
/** Every table that follows a `from` in the text; `at` is where its name ends, and there its alias stands. */
const tablesIn = (text: string): NamedTable[] =>
  [...text.matchAll(FROM_TABLE)].map((match) => {
    const table = match[1] ?? '';
    const at = match.index + match[0].length;
    const alias = /^\s+(?:as\s+)?([a-z_][a-z_0-9]*)/.exec(text.slice(at))?.[1];
    return { table, alias: alias && !NOT_AN_ALIAS.test(alias) ? alias : table, from: match.index, at };
  });
/** The tables a query reads at its own depth, in each arm of a `union`, `except` or `intersect`. */
function tablesOf(query: string): NamedTable[] {
  const outer = outerLevel(query);
  return tablesIn(query).filter(({ from }) => outer.startsWith('from', from));
}

/** The subqueries of an expression, each arm of a `union` on its own, with the text before the subquery. */
function subqueries(expression: string): { index: number; text: string; before: string }[] {
  return [...expression.matchAll(/\(\s*(?=select\b)/g)].flatMap((open) => {
    const start = open.index + open[0].length;
    return armsOf(insideParentheses(expression, start)).map(({ index, text }) => ({
      index: start + index,
      text,
      before: expression.slice(0, open.index),
    }));
  });
}
/** The subqueries whose value an expression takes, each with its first table, or the first one inside it. */
function valueReads(
  expression: string,
): (NamedTable & ReturnType<typeof subqueries>[number] & { selection: string })[] {
  return subqueries(expression).flatMap((query) => {
    const first = tablesOf(query.text)[0] ?? tablesIn(query.text)[0];
    if (!first) return [];
    const selection = query.text.slice(0, first.from).replace(/^\s*select\b/, '');
    return [{ ...query, ...first, selection, at: query.index + first.at }];
  });
}

/** Reads that an assignment takes from a subquery: `v_status := coalesce((select status …), 'offen')`. */
function assignedReads({ start, text: statement }: Statement): StateRead[] {
  const assignment = ASSIGNMENT.exec(statement);
  if (!assignment) return [];
  const from = assignment[0].length;
  return valueReads(statement.slice(from)).map(({ index, text, selection, table, alias, at, before }) => ({
    index: start + from + index,
    text,
    selection,
    table,
    alias,
    targets: [assignment[1] ?? ''],
    isPlain: before.trim() === '',
    source: start + from + at,
    replaces: false,
  }));
}

/** The variables that receive a row: `into v_id, v_status`, not the table of an `insert into`. */
const INTO =
  /(?<!\b(?:insert|merge)\s+)\binto\s+(?:strict\s+)?([a-z_][a-z_0-9.]*(?:\s*,\s*[a-z_][a-z_0-9.]*)*)/g;

/** The reads of `select … into … from …`, or of the same query with its variables last: one for each arm. */
function selectedReads({ start, text: statement }: Statement): StateRead[] {
  const into = [...outerLevel(statement).matchAll(INTO)][0];
  if (!into) return [];
  const targetsEnd = into.index + into[0].length;
  const arms = armsOf(statement);
  return arms.flatMap(({ index: armAt, text: arm }) => {
    const select = [...outerLevel(arm).matchAll(/\bselect\b/g)].at(-1)?.index;
    if (select === undefined) return [];
    const index = armAt + select;
    const text = arm.slice(select);
    const table = tablesOf(text)[0] ?? tablesIn(text)[0];
    if (!table) return [];
    const end = into.index > index ? Math.min(into.index - index, table.from) : table.from;
    const isNext = /^\s+$/.test(statement.slice(targetsEnd, index + table.from));
    return [
      {
        index: start + index,
        text,
        selection: text.slice('select'.length, end),
        table: table.table,
        alias: table.alias,
        targets: splitTopLevel(into[1] ?? ''),
        isPlain: true,
        source: start + index + table.at,
        replaces: arms.length === 1 && isNext && /^from\s+public\./.test(text.slice(table.from)),
      },
    ];
  });
}

/** Every read of a table's columns into variables. */
function readsIntoVariables(code: string): StateRead[] {
  return statementsOf(code).flatMap((statement) =>
    [...selectedReads(statement), ...assignedReads(statement)].filter(
      ({ text, table }) => text.includes(`public.${table}`) || !isQueryName(statement.text, table),
    ),
  );
}

/** `value` is the variable or the record's field that holds the state, and `reference` finds it in code. */
type SelectedState = { reference: string; value: string; column: string; variable: string; isPlain: boolean };
/** References to state columns of the first table, paired with the variables receiving them. */
function selectedStates(read: StateRead, tail: string): SelectedState[] {
  const { alias } = read;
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
          value: `${variable}.${field}`,
          column: field,
          variable,
          isPlain: read.isPlain,
        }),
      );
    if (name) {
      return STATE_COLUMN.test(name) && (!qualifier || qualifier === alias)
        ? [{ reference, value: variable, column: name, variable, isPlain: read.isPlain }]
        : [];
    }
    // An expression over the state decides like the state, but no write can compare it.
    const used = stateIn(column, alias);
    return used ? [{ reference, value: variable, column: used, variable, isPlain: false }] : [];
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
type HeldRead = Pick<StateRead, 'index' | 'text' | 'table' | 'alias' | 'source'>;
/**
 * Whether the text locks the rows of the table whose name ends at `at`, with a clause of its own query or of
 * one around it, for all their tables or for this alias. A subquery beside it locks rows of its own.
 */
function locksRows(text: string, { table, alias, at }: Omit<NamedTable, 'from'>): boolean {
  const lock = SHARE_OR_STRONGER.exec(queriesAround(text, at));
  const targets = lock?.[1]?.split(',').map((name) => name.trim());
  return !!lock && text.slice(0, at).endsWith(`public.${table}`) && (!targets || targets.includes(alias));
}
/**
 * The terms of a lock that hold the read's row: plain id selectors, optionally narrowed by organization, on
 * one source, since another can empty the lock. None when the lock may hold other rows.
 */
function rowTermsHeld(lock: string, read: HeldRead): string[] {
  const [locked] = tablesOf(lock);
  if (!locked || !locksRows(lock, locked) || /\b(?:limit|offset|skip|union)\b/.test(lock)) return [];
  const source = outerLevel(lock)
    .split(/\bfrom\b/)[1]
    ?.split(/\b(?:where|for|order|group)\b/)[0]
    ?.trim();
  const isOnly = new RegExp(String.raw`^(?:public\.)?${read.table}(?:\s+(?:as\s+)?[a-z_][a-z_0-9]*)?$`);
  if (!isOnly.test(source ?? '')) return [];
  const held = selectorTerms(lock, locked.alias);
  const decided = selectorTerms(read.text.slice(read.text.search(/\bselect\b/)), read.alias);
  const keyed = !/\bor\b/.test(read.text) && held.some((term) => term.startsWith('id='));
  return keyed && held.every((term) => STATE_SELECTOR.test(term) && decided.includes(term)) ? held : [];
}
/** The variables a statement sets: a loop's own, an assigned one, or those after `into`. */
function variablesSet(statement: string): string[] {
  const loop = /^\s*(?:<<[^>]*>>\s*)?for(?:each)?\s+([a-z_0-9.,\s]+?)\s+(?:slice\s+\d+\s+)?in\b/.exec(
    statement,
  );
  const lists = [
    loop?.[1],
    ASSIGNMENT.exec(statement)?.[1],
    ...[...statement.matchAll(INTO)].map((into) => into[1]),
  ];
  return lists.flatMap((list) => splitTopLevel(list ?? ''));
}
/** Whether the code sets the variable, or for a record's field the field or the whole record. */
function isSetIn(code: string, variable: string): boolean {
  const record = variable.split('.')[0];
  return statementsOf(code)
    .flatMap(({ text }) => variablesSet(text))
    .some((name) => name === variable || name === record);
}
/** The variable that a plain selector term compares with: `v_job.id` in `id=v_job.id`. */
const comparedWith = (term: string): string => term.slice(term.indexOf('=') + 1);
/**
 * Every later same-table write compares the state with the exact value it read, on the plain id it read.
 * Neither may be set in between, the id not even by the read. In a loop that is up to the loop's end.
 */
function stateComparedOnWrite(code: string, read: StateRead, state: SelectedState): boolean {
  const { table } = read;
  const from = read.index + read.text.length;
  const tail = code.slice(from);
  const { start: readAt, end: readEnd } = statementAt(code, read.index);
  const readIds = selectorTerms(read.text, read.alias).filter(
    (term) => term.startsWith('id=') && STATE_SELECTOR.test(term),
  );
  const write = new RegExp(String.raw`\b(?:update|delete\s+from)\s+(?:public\.)?${table}\b[^;]*`);
  const writes = [...tail.matchAll(STATE_WRITE_GLOBAL)];
  // One guarded write cannot make a second, unguarded write safe.
  return (
    writes.length > 0 &&
    writes.every((item) => {
      const statement = write.exec(tail.slice(item.index, statementAt(tail, item.index).end))?.[0];
      const where = statement ? statePredicate(statement) : undefined;
      const target = new RegExp(
        String.raw`^(?:update|delete\s+from)\s+(?:public\.)?${table}\b(?:\s+(?:as\s+)?([a-z_][a-z_0-9]*))?`,
      ).exec(statement ?? '')?.[1];
      const alias = target && !NOT_AN_ALIAS.test(target) ? target : table;
      const until = loopEnd(code, from + item.index);
      return (
        !!where &&
        !isSetIn(code.slice(readEnd, until), state.value) &&
        !/\b(?:or|case)\b/.test(where) &&
        selectorTerms(statement ?? '', alias).some(
          (term) => readIds.includes(term) && !isSetIn(code.slice(readAt, until), comparedWith(term)),
        ) &&
        new RegExp(
          String.raw`(?:^|\band)\s*(?:${alias}\.)?${state.column}\s*=\s*${state.reference}(?=\s*(?:and\b|returning\b|$))`,
        ).test(where)
      );
    })
  );
}
const STATE_WRITE_GLOBAL = new RegExp(STATE_WRITE.source, 'g');
/** Whether a part of a block with a handler ends in between, so that `to` may run without `from`. */
const leavesPart = (code: string, from: number, to: number): boolean =>
  handledParts(code).some(({ start, end }) => start < from && from < end && end < to);
/**
 * A top-level lock before the read protects the state, even when that read has no lock clause. In a block with
 * an exception handler it holds only for its own part: the block up to the handler, or that handler. And it
 * names the same row only while its variables keep their value: nothing from the lock to the function's end may
 * set one, since a loop runs its body again.
 */
function stateLockedBefore(code: string, read: HeldRead): boolean {
  return statementsOf(code.slice(0, read.index)).some(({ start, text }) => {
    const at = start + Math.max(0, text.search(/\b(?:select|perform)\b/));
    const terms = rowTermsHeld(text, read);
    if (terms.length === 0 || openBlocks(code.slice(0, at)) !== 0 || leavesPart(code, at, read.index))
      return false;
    return !terms.some((term) => isSetIn(code.slice(start), comparedWith(term)));
  });
}
/** A lock clause of the read, or an earlier lock, holds the row whose state it reads. */
function isLocked(code: string, read: HeldRead): boolean {
  // A skipped row leaves the state null, and the later write waits for that row and writes.
  const lockedHere =
    locksRows(read.text, { ...read, at: read.source - read.index }) && !/\bskip\s+locked\b/.test(read.text);
  return lockedHere || stateLockedBefore(code, read);
}

/** Whether a branch depends on a state the read took, with no write that compares the same state. */
function decidesOnRead(fn: DatabaseFunction, code: string, read: StateRead): boolean {
  const end = read.index + read.text.length;
  const after = code.slice(end);
  if (!STATE_WRITE.test(after) && !fn.isTrigger) return false;
  return selectedStates(read, after).some((state) => {
    const rereads = readsIntoVariables(after).filter((next) => next.targets.includes(state.variable));
    const reference = new RegExp(state.reference);
    // The next read that replaces the value ends the tracking: on every path, without the old value, and
    // with no handler in the rest of the function that could go on without it or hold it, nor a sibling's.
    const replaced = rereads.find(
      (next) =>
        next.replaces &&
        openBlocks(code.slice(0, end + next.index)) === 0 &&
        !new RegExp(String.raw`\b${state.variable}\b`).test(next.selection) &&
        !/\bexception\s+when\b/.test(after) &&
        !leavesPart(code, read.index, end + next.index),
    );
    const tail = after.slice(0, replaced?.index);
    const decided =
      statementsOf(tail).some(({ end: at, text }) => tail.startsWith('then', at) && reference.test(text)) ||
      [...tail.matchAll(/\bwhen\b([^;]*?)\bthen\b/g)].some(([, when = '']) => reference.test(when)) ||
      new RegExp(String.raw`\bcase\s+${state.reference}\s+when\b`).test(tail);
    if (!decided) return false;
    return (
      fn.isTrigger ||
      !state.isPlain ||
      rereads.some((next) => STATE_WRITE.test(after.slice(next.index))) ||
      !stateComparedOnWrite(code, read, state)
    );
  });
}

type ConditionRead = HeldRead & Pick<StateRead, 'source'> & { isExists: boolean };
/** The tables an `exists (…)` condition asks about, each with the query that may name their state. */
function existsReads(condition: string): (NamedTable & { index: number; text: string })[] {
  const index = condition.search(/\bselect\b/);
  const text = condition.slice(index);
  const named = tablesIn(text);
  // Around a derived table or CTE the outer query may name the state, so its first table answers for the
  // whole condition. A table at the query's own depth is a read of its own below.
  const first = named.find(({ from }) => /^from\s+public\./.test(text.slice(from))) ?? named[0];
  const isDerived = !tablesOf(text).some(({ at }) => at === first?.at);
  return [
    ...(first && isDerived ? [{ ...first, index, text }] : []),
    ...subqueries(condition).flatMap((query) =>
      tablesOf(query.text).map((read) => ({ ...read, index: query.index, text: query.text })),
    ),
  ];
}
/** Conditions that read the state themselves: `if exists (select 1 … status …)`, `if (select status …) = 'x'`. */
function readsInConditions(fn: DatabaseFunction, code: string): ConditionRead[] {
  return statementsOf(code).flatMap(({ start, text: statement }): ConditionRead[] => {
    const opening = /^\s*(?:if|elsif)\b/.exec(statement)?.[0];
    if (!opening) return [];
    const from = start + opening.length;
    const condition = statement.slice(opening.length);
    if (!fn.isTrigger && !STATE_WRITE.test(code.slice(from + condition.length))) return [];
    const isTable = (table: string): boolean =>
      condition.includes(`public.${table}`) || !isQueryName(code, table);
    if (/^\s*(?:not\s+)?exists\s*\(\s*select\b/.test(condition))
      return existsReads(condition)
        .filter(({ text, table, alias }) => isTable(table) && stateIn(text, alias))
        .map(({ index, text, table, alias, at }) => ({
          index: from + index,
          text,
          table,
          alias,
          source: from + index + at,
          isExists: true,
        }));
    // An EXISTS behind another term is no case: most of what it asks about is history that never changes.
    return valueReads(condition)
      .filter(({ before, table }) => !/\bexists\s*$/.test(before) && isTable(table))
      .filter(({ selection, alias }) => stateIn(selection, alias))
      .map(({ index, text, table, alias, at }) => ({
        index: from + index,
        text,
        table,
        alias,
        source: from + at,
        isExists: false,
      }));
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
        .filter((read) => (read.isExists ? !stateLockedBefore(code, read) : !isLocked(code, read)))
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
