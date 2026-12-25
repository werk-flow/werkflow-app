// Rule test: a database function reads a project's work state from app_private.resolve_project_execution_state.
import { describe, expect, test } from 'bun:test';
import {
  committedMigrations,
  type DatabaseFunction,
  latestDatabaseFunctions,
  type Migration,
} from './database-functions';

// Tier 2 for "one owner module per domain rule" (docs/technical/code-quality.md).
// A project without its own state follows its jobs. Seven functions read only its
// own state or its old status, so the page offered steps that the database then
// refused (werk-flow/werkflow-planning#1253, #1255). Three shapes are refused:
// 1. A call of resolve_legacy_project_execution_state outside the rule. The old
//    status counts only for a project without jobs, which the rule decides.
// 2. A function that writes and compares execution_state_override with a state.
//    A trigger compares its own row, and a list may sort by the column.
// 3. A function that writes and compares projects.status_override with a status.
// What an update sets is no comparison. A value copied into a variable first, or
// compared with another column, passes: review holds that.
const RULE = 'app_private.resolve_project_execution_state';
const OLD_STATUS_RULE = 'app_private.resolve_legacy_project_execution_state';
const UPDATE_SET = /\bupdate\s+[\w.]+(?:\s+\w+)?\s+set\b[^;]*?(?=\bwhere\b|\bfrom\b|;)/g;
// The column, a cast, the end of a coalesce with a default, then the comparison.
const COMPARED =
  /\b(?:execution_state|status)_override(?:::[\w.]+)?(?:\s*,\s*'\w*'(?:::[\w.]+)?\s*\))?\s*(?:(?:=|<>|!=|(?:not\s+)?in\s*\(|is\s+(?:not\s+)?distinct\s+from)\s*'|when\s+')/;

/** Reads past the rule until its own fix (werk-flow/werkflow-planning#1326). */
const KNOWN_BREACHES = [/^public\.apply_work_template_unserialized\(/];

/** Each function that decides by a project's state without the rule. */
function readsPastTheRule(functions: readonly DatabaseFunction[]): string[] {
  return functions
    .filter(
      ({ name, body, isTrigger, isReadOnly }) =>
        name !== RULE &&
        name !== OLD_STATUS_RULE &&
        (body.includes('resolve_legacy_project_execution_state') ||
          (!isTrigger && !isReadOnly && COMPARED.test(body.replace(UPDATE_SET, '')))),
    )
    .map(({ signature }) => signature)
    .sort();
}

describe("a project's work state has one rule", () => {
  test('every database function reads it from the rule', () => {
    const functions = latestDatabaseFunctions(committedMigrations());
    expect(functions.map(({ name }) => name)).toContain(RULE);
    const breaches = readsPastTheRule(functions);
    expect(breaches.filter((signature) => !KNOWN_BREACHES.some((known) => known.test(signature)))).toEqual(
      [],
    );
    // A fixed function leaves the list.
    expect(KNOWN_BREACHES.filter((known) => !breaches.some((signature) => known.test(signature)))).toEqual(
      [],
    );
  });

  const decide = (read: string, attributes = ''): Migration[] => [
    {
      file: 'probe.sql',
      sql: `create function public.probe(p_project_id uuid) returns void language plpgsql ${attributes} as $$
        declare v_project public.projects%rowtype;
        begin
          select * into v_project from public.projects project where project.id = p_project_id for update;
          if ${read} then raise exception 'work_cancelled'; end if;
        end; $$;`,
    },
  ];
  const findings = (read: string, attributes?: string): string[] =>
    readsPastTheRule(latestDatabaseFunctions(decide(read, attributes)));

  test('the three flagged shapes fail', () => {
    for (const read of [
      `coalesce(v_project.execution_state_override,
        app_private.resolve_legacy_project_execution_state(v_project.status_override)) = 'cancelled'`,
      `v_project.execution_state_override = 'cancelled'`,
      `v_project.execution_state_override in ('execution_complete', 'handed_over')`,
      `v_project.execution_state_override is not distinct from 'cancelled'`,
      `v_project.status_override is not distinct from 'abgeschlossen'`,
      `v_project.status_override = 'abgeschlossen'`,
      `v_project.execution_state_override::text = 'cancelled'`,
      `coalesce(v_project.execution_state_override, 'not_started') = 'cancelled'`,
      `case v_project.status_override when 'abgeschlossen' then true else false end`,
    ])
      expect(findings(read)).toEqual(['public.probe(uuid)']);
    // The old status misleads a read-only function as well.
    expect(
      findings(
        `app_private.resolve_legacy_project_execution_state(v_project.status_override) = 'cancelled'`,
        'stable',
      ),
    ).toEqual(['public.probe(uuid)']);
  });

  test('the rule itself and a check for an own state pass', () => {
    expect(findings(`app_private.resolve_project_execution_state(v_project.id) = 'cancelled'`)).toEqual([]);
    expect(findings('v_project.execution_state_override is null')).toEqual([]);
    expect(
      findings(`true then
        update public.projects set updated_at = now(), status_override = 'geparkt',
          execution_state_override = 'cancelled' where id = p_project_id; end if; if false`),
    ).toEqual([]);
  });
});
