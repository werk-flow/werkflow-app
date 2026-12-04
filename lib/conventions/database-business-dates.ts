import { outsideQuotes, type DatabaseFunction } from './database-functions';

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
        !/^(?:from|select|return|then|else|when|default|as)$/.test(precedingWord)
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
    reduce(
      String.raw`(?:pg_catalog\.)?date_trunc\s*\(\s*${LITERAL}\s*,\s*${MARKER}(?:\s*,\s*${LITERAL})?\s*\)`,
      (sql, clock) => calendar(sql, clock, /,\s*'europe\/berlin'\s*\)$/.test(sql)),
    );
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
    const expressions = unsafeExpressions(fn.body);
    if (expressions.length) problems.set(fn.name, [...(problems.get(fn.name) ?? []), ...expressions]);
  }
  return problems;
}
