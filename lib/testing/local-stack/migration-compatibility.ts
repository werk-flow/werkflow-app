import {
  type DatabaseFunction,
  latestDatabaseFunctions,
  splitTopLevel,
} from '../../conventions/database-functions';

const DESTRUCTIVE_STATEMENTS: readonly RegExp[] = [
  /^drop\s/,
  /^truncate\b/,
  /^delete\s+from\b/,
  /^alter\s+(table|publication)\b.*\bdrop\s+(column|constraint|table)\b/,
  /^alter\s+(table|view|materialized\s+view|function|procedure|type|sequence|index|schema)\b.*\srename\b/,
  /\balter\s+column\s+\S+\s+(set\s+data\s+)?type\b/,
];

/** What older code may not survive, checked from RELEASE_MARKER_AFTER on. A revoke on a function is a new function's default-grant revoke. */
const COMPATIBILITY_STATEMENTS: readonly RegExp[] = [
  /^alter\s+type\b.*\brename\s+value\b/,
  /^alter\s+policy\b/,
];
/** A revoke of table access; on a table the migration creates, it is the new table's default-grant revoke. */
const TABLE_REVOKE = /^revoke\b(?!.*\bon\s+(?:all\s+)?functions?\b).*?\bon\s+(?:table\s+)?([\w."]+)/;

/** Statements that tighten a table the migration did not create, so older code's writes may fail. */
const TIGHTENING_STATEMENTS: readonly RegExp[] = [
  /^alter\s+table\s+(?:only\s+)?(?:if\s+exists\s+)?([\w."]+)\b.*\badd\s+(?:constraint\s+\S+\s+)?(?:check|unique|foreign\s+key|primary\s+key|exclude)\b/,
  /^create\s+unique\s+index\b.*?\bon\s+(?:only\s+)?([\w."]+)/,
  /^alter\s+table\s+(?:only\s+)?(?:if\s+exists\s+)?([\w."]+)\b.*\balter\s+column\s+\S+\s+set\s+not\s+null\b/,
  /^alter\s+table\s+(?:only\s+)?(?:if\s+exists\s+)?([\w."]+)\b.*\b(?:enable|force)\s+row\s+level\s+security\b/,
];
const ALTERED_TABLE = /^alter\s+table\s+(?:only\s+)?(?:if\s+exists\s+)?([\w."]+)/;
const ADDED_COLUMN = /(?:^|\s)add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?(.+)$/;
/** Only a plain CREATE TABLE proves the table is new: IF NOT EXISTS may meet an existing one. */
const CREATED_TABLE = /^create\s+table\s+(?!if\s+not\s+exists\b)([\w."]+)/;

const MARKER = /--\s*@destructive:\s*(\S.{9,})$/m;
const RELEASE_MARKER = /--\s*@destructive:\s*after release [0-9a-f]{7,40}:\s*(\S.{9,})$/m;

const tableName = (name: string): string => name.replaceAll('"', '').replace(/^public\./, '');

type Statement = { line: number; text: string; leadingComments: string };

function endOfQuoted(sql: string, start: number): number {
  const quote = sql[start];
  let index = start + 1;
  while (index < sql.length) {
    if (sql[index] === quote && sql[index + 1] === quote) index += 2;
    else if (sql[index] === quote) return index + 1;
    else index += 1;
  }
  return sql.length;
}

/** Top-level statements with their start line and the comments directly above them. */
function topLevelStatements(sql: string): Statement[] {
  const statements: Statement[] = [];
  let text = '';
  let leadingComments = '';
  let line = 1;
  let startLine = 1;
  let index = 0;
  const skip = (end: number, replacement: string): void => {
    line += (sql.slice(index, end).match(/\n/g) ?? []).length;
    text += replacement;
    index = end;
  };
  while (index < sql.length) {
    const char = sql[index];
    if (char === '-' && sql[index + 1] === '-') {
      const newline = sql.indexOf('\n', index);
      const end = newline < 0 ? sql.length : newline;
      if (!text.trim()) leadingComments += `${sql.slice(index, end)}\n`;
      index = end;
      continue;
    }
    if (char === '/' && sql[index + 1] === '*') {
      const close = sql.indexOf('*/', index + 2);
      skip(close < 0 ? sql.length : close + 2, ' ');
      continue;
    }
    // A dollar-quote tag is empty or an identifier: a letter or underscore, then letters, digits or underscores.
    const dollarTag = char === '$' ? /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(index)) : null;
    if (dollarTag) {
      const close = sql.indexOf(dollarTag[0], index + dollarTag[0].length);
      skip(close < 0 ? sql.length : close + dollarTag[0].length, ' $body$ ');
      continue;
    }
    if (char === '"') {
      const end = endOfQuoted(sql, index);
      skip(end, sql.slice(index, end));
      continue;
    }
    if (char === "'") {
      skip(endOfQuoted(sql, index), " 'text' ");
      continue;
    }
    if (char === ';') {
      if (text.trim()) {
        statements.push({
          line: startLine,
          text: text.trim().replace(/\s+/g, ' ').toLowerCase(),
          leadingComments,
        });
      }
      text = '';
      leadingComments = '';
      index += 1;
      continue;
    }
    if (!text.trim() && /\S/.test(char ?? '')) startLine = line;
    if (char === '\n') line += 1;
    text += char;
    index += 1;
  }
  if (text.trim())
    statements.push({
      line: startLine,
      text: text.trim().replace(/\s+/g, ' ').toLowerCase(),
      leadingComments,
    });
  return statements;
}

/** The tables a plain CREATE TABLE of these statements creates. */
function createdTables(statements: readonly Statement[]): Set<string> {
  return new Set(
    statements.flatMap((statement) => {
      const name = CREATED_TABLE.exec(statement.text)?.[1];
      return name ? [tableName(name)] : [];
    }),
  );
}

/** `line: statement` for every statement the previous release may not survive that lacks its marker. */
export function unmarkedDestructiveStatements(sql: string, releaseRule = false): string[] {
  const marker = releaseRule ? RELEASE_MARKER : MARKER;
  const statements = topLevelStatements(sql);
  const created = createdTables(statements);
  const onExistingTable = (pattern: RegExp, text: string): boolean => {
    const name = pattern.exec(text)?.[1];
    return name !== undefined && !created.has(tableName(name));
  };
  // A new NOT NULL column without a default, in either order of its clauses, on a table that existed.
  const addsRequiredColumn = (text: string): boolean =>
    onExistingTable(ALTERED_TABLE, text) &&
    splitTopLevel(text).some((action) => {
      const column = ADDED_COLUMN.exec(action)?.[1];
      return (
        column !== undefined &&
        !/^(?:constraint|check|unique|primary|foreign|exclude)\b/.test(column) &&
        /\bnot\s+null\b/.test(column) &&
        !/\b(?:default|generated)\b/.test(column)
      );
    });
  return statements
    .filter(
      (statement) =>
        DESTRUCTIVE_STATEMENTS.some((pattern) => pattern.test(statement.text)) ||
        (releaseRule &&
          (COMPATIBILITY_STATEMENTS.some((pattern) => pattern.test(statement.text)) ||
            onExistingTable(TABLE_REVOKE, statement.text) ||
            TIGHTENING_STATEMENTS.some((pattern) => onExistingTable(pattern, statement.text)) ||
            addsRequiredColumn(statement.text))),
    )
    .filter((statement) => !marker.test(statement.leadingComments))
    .map((statement) => `${statement.line}: ${statement.text.slice(0, 100)}`);
}

const ADDED_FOREIGN_KEY = /^add\s+(?:constraint\s+(?:"(?:[^"]|"")*"|\S+)\s+)?foreign\s+key\b/;
const ADDED_CHECK = /^add\s+(?:constraint\s+(?:"(?:[^"]|"")*"|\S+)\s+)?check\b/;

/** `line: statement` for every CHECK or requested foreign key added to an existing table without NOT VALID. */
export function validatedConstraintsOnExistingTables(sql: string, foreignKeys = false): string[] {
  const statements = topLevelStatements(sql);
  const created = createdTables(statements);
  return statements
    .filter((statement) => {
      const altered = ALTERED_TABLE.exec(statement.text);
      return (
        altered?.[1] !== undefined &&
        !created.has(tableName(altered[1])) &&
        splitTopLevel(statement.text.slice(altered[0].length)).some(
          (action) =>
            ((ADDED_CHECK.test(action) || (foreignKeys && ADDED_FOREIGN_KEY.test(action))) &&
              !/\bnot\s+valid$/.test(action)) ||
            // A column's own CHECK cannot be NOT VALID: add it as a separate constraint.
            (/^add\s/.test(action) &&
              !ADDED_CHECK.test(action) &&
              !ADDED_FOREIGN_KEY.test(action) &&
              (/\bcheck\s*\(/.test(action) || (foreignKeys && /\breferences\b/.test(action)))),
        )
      );
    })
    .map((statement) => `${statement.line}: ${statement.text.slice(0, 100)}`);
}

/** Tier 2: new migrations keep old callers and skip validation scans on existing tables. */
export function newMigrationCompatibilityProblems(
  sql: string,
  previous: readonly DatabaseFunction[],
): string[] {
  const problems = unmarkedDestructiveStatements(sql, true).map(
    (statement) =>
      `${statement}. Expand only: add the replacement first, then mark the retired operation with -- @destructive: after release <production commit>: <why that build no longer needs it> (docs/technical/environments.md#the-migration-rule).`,
  );
  problems.push(
    ...validatedConstraintsOnExistingTables(sql, true).map(
      (statement) =>
        `${statement}. Add CHECK and foreign-key constraints on existing tables NOT VALID; validate them separately (docs/technical/environments.md#the-migration-rule).`,
    ),
  );
  for (const statement of topLevelStatements(sql)) {
    if (!/^create\s+(?:or\s+replace\s+)?function\b/.test(statement.text)) continue;
    for (const defined of latestDatabaseFunctions([{ file: '', sql: statement.text }])) {
      const sameName = previous.filter((fn) => fn.name === defined.name);
      if (
        !sameName.length ||
        sameName.some(
          (fn) =>
            fn.signature === defined.signature && fn.parameters.join(',') === defined.parameters.join(','),
        )
      )
        continue;
      if (RELEASE_MARKER.test(statement.leadingComments)) continue;
      problems.push(
        `${statement.line}: ${defined.signature}. Keep the previous function signature and parameter names for old callers, use a new function name, or mark the change -- @destructive: after release <production commit>: <why that build no longer calls it> (docs/technical/environments.md#the-migration-rule).`,
      );
    }
  }
  return problems;
}
