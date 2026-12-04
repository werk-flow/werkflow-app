import { insideParentheses, outsideQuotes, splitTopLevel, type DatabaseFunction } from './database-functions';

// A small expression reducer, not a SQL parser. Follow direct clock expressions
// through parentheses, the two zone spellings and calendar conversions. A zone
// elsewhere in a statement cannot make its other clock expressions safe.
type ClockExpression = {
  sql: string;
  transaction: boolean;
  berlin: boolean;
};

const MARKER = String.raw`\x00business_clock_\d+\x00`;
const CLOCK =
  /\b(?:(?:pg_catalog\.)?(?:now|transaction_timestamp|statement_timestamp|clock_timestamp)\s*\(\s*\)|current_timestamp(?:\s*\(\s*\d*\s*\))?)/g;
const LITERAL = String.raw`'(?:[^']|'')*'`;

function reduceDateTrunc(
  sql: string,
  convert: (sql: string, marker: string, zone: string | undefined) => string,
): string {
  const calls = [...outsideQuotes(sql).matchAll(/\b(?:pg_catalog\.)?date_trunc\s*\(/g)];
  for (const call of calls.reverse()) {
    const start = call.index + call[0].length;
    const argumentsText = insideParentheses(sql, start);
    const args = splitTopLevel(argumentsText);
    const clock = args[1];
    if (!clock || !new RegExp(`^${MARKER}$`).test(clock)) continue;
    const end = start + argumentsText.length + 1;
    sql = sql.slice(0, call.index) + convert(sql.slice(call.index, end), clock, args[2]) + sql.slice(end);
  }
  return sql;
}

function unsafeExpressions(body: string): string[] {
  const expressions = new Map<string, ClockExpression>();
  const problems = new Set<string>();
  const code = outsideQuotes(body);
  for (const match of code.matchAll(/\b(?:current_date|localtimestamp(?:\s*\(\s*\d*\s*\))?)\b/g)) {
    problems.add(match[0]);
  }
  const remember = (expression: ClockExpression): string => {
    const marker = `\0business_clock_${expressions.size}\0`;
    expressions.set(marker, expression);
    return marker;
  };
  let reduced = body.replace(CLOCK, (sql: string, offset: number) => {
    if (!code.slice(offset, offset + sql.length).trim()) return sql;
    return remember({ sql, transaction: !/clock_timestamp/.test(sql), berlin: false });
  });
  const reduce = (
    pattern: string,
    convert: (sql: string, clock: ClockExpression) => ClockExpression,
    grouping = false,
  ): void => {
    reduced = reduced.replace(new RegExp(pattern, 'g'), (sql: string, offset: number) => {
      const precedingWord = /([a-z_][a-z_0-9]*)\s*$/.exec(reduced.slice(0, offset))?.[1];
      if (
        grouping &&
        precedingWord &&
        !/^(?:from|select|return|then|else|when|default|as|where|having|and|or|not|on|by|in|is|values|set|using|distinct|between|if|elsif|while|until)$/.test(
          precedingWord,
        )
      )
        return sql;
      const marker = new RegExp(MARKER).exec(sql)?.[0];
      const clock = marker ? expressions.get(marker) : undefined;
      if (!clock || !marker) throw new Error('business_date_expression_missing');
      return remember(convert(sql.replace(marker, clock.sql), clock));
    });
  };
  let previous: string;
  do {
    previous = reduced;
    reduce(String.raw`\(\s*${MARKER}\s*\)`, (sql, clock) => ({ ...clock, sql }), true);
    reduce(
      String.raw`(?:${MARKER}\s+at\s+time\s+zone\s+${LITERAL}|(?:pg_catalog\.)?timezone\s*\(\s*${LITERAL}\s*,\s*${MARKER}\s*\))`,
      (sql, clock) => ({
        ...clock,
        sql,
        berlin: /'europe\/berlin'/.test(sql) && !/\bat\s+time\s+zone|\btimezone\s*\(/.test(clock.sql),
      }),
    );
    const calendar = (sql: string, clock: ClockExpression, explicitBerlin = false): ClockExpression => {
      if (clock.transaction || !(clock.berlin || explicitBerlin)) problems.add(sql);
      return { ...clock, sql };
    };
    reduce(String.raw`${MARKER}\s*::\s*(?:pg_catalog\.)?date\b`, calendar);
    reduce(String.raw`(?:pg_catalog\.)?date\s*\(\s*${MARKER}\s*\)`, calendar);
    reduce(String.raw`cast\s*\(\s*${MARKER}\s+as\s+date\s*\)`, calendar);
    reduced = reduceDateTrunc(reduced, (sql, marker, zone) => {
      const clock = expressions.get(marker);
      if (!clock) throw new Error('business_date_expression_missing');
      return remember(
        calendar(
          sql.replace(marker, clock.sql),
          zone === undefined ? clock : { ...clock, berlin: false },
          zone === "'europe/berlin'",
        ),
      );
    });
    reduce(
      String.raw`extract\s*\(\s*(?:year|month|day|week|dow|doy|isodow|isoyear|quarter|decade|century|millennium)\s+from\s+${MARKER}\s*\)`,
      calendar,
    );
  } while (reduced !== previous);
  return [...problems];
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
