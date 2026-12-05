import { insideParentheses, outsideQuotes, splitTopLevel, type DatabaseFunction } from './database-functions';

// Follow direct clock expressions through grouping, zones and calendar calls.
// A zone elsewhere in a statement cannot excuse a different clock expression.
type ClockExpression = { sql: string; transaction: boolean; berlin: boolean };
type Reduction = { clocks: Map<string, ClockExpression>; problems: Set<string> };

const MARKER = String.raw`\x00business_clock_\d+\x00`;
const BUILTIN = String.raw`(?<![a-z_0-9.])(?:pg_catalog\s*\.\s*)?`;
const CLOCK = new RegExp(
  String.raw`${BUILTIN}(?:(?:now|transaction_timestamp|statement_timestamp|clock_timestamp)\s*\(\s*\)|current_timestamp(?:\s*\(\s*\d*\s*\))?)`,
  'g',
);
const CALENDAR_FIELDS = 'year|month|day|week|dow|doy|isodow|isoyear|quarter|decade|century|millennium';
const CALENDAR_FIELD = new RegExp(`^'(?:${CALENDAR_FIELDS})'$`);
const GROUPING_KEYWORD =
  /^(?:from|select|all|distinct|case|return|next|query|then|else|when|default|as|where|having|and|or|not|on|by|in|is|values|set|using|between|if|elsif|while|until|limit|offset|perform)$/;

function rememberClockExpression(state: Reduction, clock: ClockExpression): string {
  const marker = `\0business_clock_${state.clocks.size}\0`;
  state.clocks.set(marker, clock);
  return marker;
}

function calendar(state: Reduction, sql: string, clock: ClockExpression, explicitBerlin = false): string {
  if (clock.transaction || !(clock.berlin || explicitBerlin)) state.problems.add(sql);
  return rememberClockExpression(state, { ...clock, sql });
}

function zoned(state: Reduction, sql: string, clock: ClockExpression, zone: string): string {
  return rememberClockExpression(state, {
    ...clock,
    sql,
    berlin: zone === "'europe/berlin'" && !/\bat\s+time\s+zone|\btimezone\s*\(/.test(clock.sql),
  });
}

function rewriteZones(sql: string, state: Reduction): string {
  const sites = [...outsideQuotes(sql).matchAll(new RegExp(`(${MARKER})\\s+at\\s+time\\s+zone\\b`, 'g'))];
  for (const site of sites.reverse()) {
    const marker = site[1] ?? '';
    const clock = state.clocks.get(marker);
    const afterKeyword = site.index + site[0].length;
    const whitespace = /^\s*/.exec(sql.slice(afterKeyword))?.[0].length ?? 0;
    const start = afterKeyword + whitespace;
    const text = sql.slice(start);
    const atom =
      /^(?:'(?:[^']|'')*'|(?:"(?:[^"]|"")*"|[a-z_][a-z_0-9]*)(?:\s*\.\s*(?:"(?:[^"]|"")*"|[a-z_][a-z_0-9]*))*)/.exec(
        text,
      )?.[0] ?? '';
    const open = /^\s*\(/.exec(text.slice(atom.length));
    let zone = atom;
    if (open) {
      const operandStart = atom.length + open[0].length;
      zone = text.slice(0, operandStart + insideParentheses(text, operandStart).length + 1);
    }
    if (!clock || !zone) continue;
    const end = start + zone.length;
    sql =
      sql.slice(0, site.index) +
      zoned(state, sql.slice(site.index, end).replace(marker, clock.sql), clock, zone) +
      sql.slice(end);
  }
  return sql;
}

function rewriteCalls(sql: string, state: Reduction): string {
  const calls = [
    ...outsideQuotes(sql).matchAll(new RegExp(`${BUILTIN}(timezone|date_trunc|date_part|date)\\s*\\(`, 'g')),
  ];
  for (const call of calls.reverse()) {
    const name = call[1];
    const start = call.index + call[0].length;
    const argumentsText = insideParentheses(sql, start);
    const args = splitTopLevel(argumentsText);
    const marker = args[name === 'date' ? 0 : 1] ?? '';
    const clock = state.clocks.get(marker);
    if (!clock || (name === 'date_part' && !CALENDAR_FIELD.test(args[0] ?? ''))) continue;
    const end = start + argumentsText.length + 1;
    const expression = sql.slice(call.index, end).replace(marker, clock.sql);
    let replacement: string;
    if (name === 'timezone') replacement = zoned(state, expression, clock, args[0] ?? '');
    else
      replacement = calendar(
        state,
        expression,
        name === 'date_trunc' && args[2] !== undefined ? { ...clock, berlin: false } : clock,
        name === 'date_trunc' && args[2] === "'europe/berlin'",
      );
    sql = sql.slice(0, call.index) + replacement + sql.slice(end);
  }
  return sql;
}

function unsafeExpressions(quotedBody: string): string[] {
  // Only call names are unquoted. A quoted alias named "current_date" remains data.
  const body = quotedBody
    .replace(
      /"(now|transaction_timestamp|statement_timestamp|clock_timestamp|timezone|date_trunc|date_part|date)"(?=\s*\()/g,
      '$1',
    )
    .replace(/"pg_catalog"(?=\s*\.)/g, 'pg_catalog');
  const state: Reduction = { clocks: new Map(), problems: new Set() };
  const code = outsideQuotes(body);
  for (const match of code.matchAll(/\b(?:current_date|localtimestamp(?:\s*\(\s*\d*\s*\))?)\b/g))
    state.problems.add(match[0]);
  let reduced = body.replace(CLOCK, (sql: string, offset: number) =>
    code.slice(offset, offset + sql.length).trim()
      ? rememberClockExpression(state, { sql, transaction: !/clock_timestamp/.test(sql), berlin: false })
      : sql,
  );
  const reduce = (pattern: string, grouping = false): void => {
    reduced = reduced.replace(new RegExp(pattern, 'g'), (sql: string, offset: number) => {
      const word = /("(?:[^"]|"")*"|[a-z_][a-z_0-9]*)\s*$/.exec(reduced.slice(0, offset))?.[1];
      if (grouping && word && !GROUPING_KEYWORD.test(word)) return sql;
      const marker = new RegExp(MARKER).exec(sql)?.[0] ?? '';
      const clock = state.clocks.get(marker);
      if (!clock) throw new Error('business_date_expression_missing');
      const expression = sql.replace(marker, clock.sql);
      return grouping
        ? rememberClockExpression(state, { ...clock, sql: expression })
        : calendar(state, expression, clock);
    });
  };
  let previous: string;
  do {
    previous = reduced;
    reduce(String.raw`\(\s*${MARKER}\s*\)`, true);
    reduced = rewriteZones(reduced, state);
    reduce(String.raw`${MARKER}\s*::\s*(?:pg_catalog\.)?date\b`);
    reduce(String.raw`${BUILTIN}cast\s*\(\s*${MARKER}\s+as\s+date\s*\)`);
    reduced = rewriteCalls(reduced, state);
    reduce(String.raw`${BUILTIN}extract\s*\(\s*(?:${CALENDAR_FIELDS})\s+from\s+${MARKER}\s*\)`);
  } while (reduced !== previous);
  return [...state.problems];
}

/** Direct unsafe calendar expressions, grouped by function name across overloads. */
export function unsafeBusinessDateFunctions(functions: readonly DatabaseFunction[]): Map<string, string[]> {
  const problems = new Map<string, string[]>();
  for (const fn of functions) {
    const expressions = unsafeExpressions(fn.quotedBody);
    if (expressions.length) problems.set(fn.name, [...(problems.get(fn.name) ?? []), ...expressions]);
  }
  return problems;
}
