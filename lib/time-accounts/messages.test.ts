import { describe, expect, test } from 'bun:test';

import ts from 'typescript';

import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { parseProductSource } from '@/lib/conventions/product-sources';
import { REALTIME_TABLES } from '@/lib/realtime/tables';
import {
  TIME_ACCOUNT_SETTINGS_LIVE_TABLES,
  TIME_PERIOD_DETAIL_LIVE_TABLES,
  TIME_PERIOD_LIST_LIVE_TABLES,
} from './live-tables';
import {
  getClosePeriodFailureMessage,
  getTimeAccountFailureMessage,
  isTimeAccountFailureCode,
} from './messages';

describe('period close refusal', () => {
  test('a running session names every employee whose time still runs', () => {
    const message = getClosePeriodFailureMessage({
      success: false,
      error: 'period_open_sessions',
      employeeNames: ['Anna Berg', 'Ben Krüger'],
    });
    expect(message).toContain('Anna Berg und Ben Krüger');
    expect(message).toContain('Zeiterfassung läuft');
  });

  test('a running session without names still explains the refusal', () => {
    expect(getClosePeriodFailureMessage({ success: false, error: 'period_open_sessions' })).toContain(
      'solange eine Zeiterfassung läuft',
    );
  });

  test('invalid input and an already closed month take the shared sentences', () => {
    expect(getClosePeriodFailureMessage({ success: false, error: 'invalid_input' })).toBe(
      SHARED_FAILURE_MESSAGES.invalid_input,
    );
    expect(getClosePeriodFailureMessage({ success: false, error: 'period_closed' })).toBe(
      SHARED_FAILURE_MESSAGES.period_closed,
    );
  });

  test('only known database refusals pass through to the user', () => {
    expect(isTimeAccountFailureCode('close', 'period_open_sessions')).toBe(true);
    expect(isTimeAccountFailureCode('close', 'stale_calculation')).toBe(true);
    expect(isTimeAccountFailureCode('close', 'period_pending_corrections')).toBe(true);
    expect(isTimeAccountFailureCode('close', 'duplicate key value violates unique constraint')).toBe(false);
  });
});

describe('period form refusals', () => {
  test('each action accepts only its own codes', () => {
    expect(isTimeAccountFailureCode('prepare', 'stale_source_fingerprint')).toBe(true);
    expect(isTimeAccountFailureCode('reopen', 'period_order_conflict')).toBe(true);
    expect(isTimeAccountFailureCode('generateExport', 'missing_code_mapping')).toBe(true);
    expect(isTimeAccountFailureCode('downloadExport', 'export_not_ready')).toBe(true);
    expect(isTimeAccountFailureCode('reopen', 'stale_calculation')).toBe(false);
    expect(isTimeAccountFailureCode('decideFinding', 'permission denied for table')).toBe(false);
  });

  test('a failed responsibility read reads as a retry, not as a refusal', () => {
    for (const action of ['prepare', 'decideFinding', 'close', 'generateExport', 'downloadExport'] as const) {
      const message = getTimeAccountFailureMessage(action, 'responsibility_load_failed');
      expect(message).toContain('Versuche es');
      expect(message).not.toBe(getTimeAccountFailureMessage(action, 'forbidden'));
    }
  });

  test('a failed export read takes the shared load sentence, never "not ready" or "not closed"', () => {
    for (const action of ['generateExport', 'downloadExport'] as const) {
      expect(isTimeAccountFailureCode(action, 'load_failed')).toBe(true);
      expect(getTimeAccountFailureMessage(action, 'load_failed')).toBe(SHARED_FAILURE_MESSAGES.load_failed);
    }
  });

  test('every action has its own German sentence for a refusal and a fallback', () => {
    expect(getTimeAccountFailureMessage('prepare', 'prepare_failed')).toBe(
      'Die Periode konnte nicht vorbereitet werden. Versuche es erneut.',
    );
    expect(getTimeAccountFailureMessage('reopen', 'reason_required')).toBe(
      'Gib einen Grund für das Wiederöffnen an.',
    );
    expect(getTimeAccountFailureMessage('generateExport', 'mapping_not_configured')).toContain(
      'Lohnarten-Zuordnung',
    );
    expect(getTimeAccountFailureMessage('downloadExport', 'download_failed')).toBe(
      'Der Lohnexport konnte nicht heruntergeladen werden. Versuche es erneut.',
    );
  });

  test('invalid input and a closed month take the shared sentences', () => {
    expect(getTimeAccountFailureMessage('decideFinding', 'invalid_input')).toBe(
      SHARED_FAILURE_MESSAGES.invalid_input,
    );
    expect(getTimeAccountFailureMessage('prepare', 'period_closed')).toBe(
      SHARED_FAILURE_MESSAGES.period_closed,
    );
  });
});

describe('time-account settings refusals', () => {
  test('the database refusals of the settings RPCs pass through, raw messages do not', () => {
    expect(isTimeAccountFailureCode('decideAdjustment', 'not_responsible_or_self_approval')).toBe(true);
    expect(isTimeAccountFailureCode('decideAdjustment', 'request_not_pending')).toBe(true);
    expect(isTimeAccountFailureCode('submitAdjustment', 'stale_version')).toBe(true);
    expect(isTimeAccountFailureCode('openAccount', 'employee_not_found')).toBe(true);
    expect(isTimeAccountFailureCode('createMapping', 'employee_number_required')).toBe(true);
    expect(isTimeAccountFailureCode('assignPolicy', 'duplicate key value violates unique constraint')).toBe(
      false,
    );
  });

  test('the database role refusal takes the shared sentence', () => {
    expect(getTimeAccountFailureMessage('openAccount', 'not_authorized')).toBe(
      SHARED_FAILURE_MESSAGES.not_authorized,
    );
  });

  test('a stale account and a decided request tell the user to reload', () => {
    expect(getTimeAccountFailureMessage('submitAdjustment', 'stale_version')).toContain('Lade die Seite neu');
    expect(getTimeAccountFailureMessage('decideAdjustment', 'request_not_pending')).toContain(
      'bereits entschieden',
    );
  });

  test('every settings action has its own fallback', () => {
    expect(getTimeAccountFailureMessage('createPolicy', 'policy_save_failed')).toBe(
      'Die Regel konnte nicht gespeichert werden. Versuche es erneut.',
    );
    expect(getTimeAccountFailureMessage('createMapping', 'mapping_failed')).toBe(
      'Die Zuordnung konnte nicht gespeichert werden. Versuche es erneut.',
    );
  });
});

describe('period page live tables', () => {
  test('both period pages re-read on the published period root', () => {
    // decide_time_period_finding, prepare, close and reopen bump time_periods.
    expect(TIME_PERIOD_LIST_LIVE_TABLES).toContain('time_periods');
    expect(TIME_PERIOD_DETAIL_LIVE_TABLES).toContain('time_periods');
  });

  test('the list re-reads when the hint of a closed month can change', () => {
    // An absence changed after the close, the rule assigned to the person and a
    // new version of a rule each add or lift the hint (werk-flow/werkflow-planning#1076).
    for (const table of [
      'vacation_requests',
      'sickness_reports',
      'time_account_policy_assignments',
      'time_account_policies',
    ] as const)
      expect(TIME_PERIOD_LIST_LIVE_TABLES).toContain(table);
  });

  test('the detail names every table once', () => {
    expect(new Set(TIME_PERIOD_DETAIL_LIVE_TABLES).size).toBe(TIME_PERIOD_DETAIL_LIVE_TABLES.length);
  });

  test('the detail re-reads when a blocking session starts or ends', () => {
    expect(TIME_PERIOD_DETAIL_LIVE_TABLES).toContain('time_sessions');
  });

  test('the detail re-reads its Berufsschule minutes when any of their sources changes', () => {
    // A school day, a vacation or sickness over it, a schedule, a condition,
    // the holiday region, a closure day, an entry or exit date, the absence
    // policy and its assignment each change the minutes (werk-flow/werkflow-planning#165).
    for (const table of [
      'school_days',
      'vacation_requests',
      'sickness_reports',
      'work_schedules',
      'employment_conditions',
      'employee_records',
      'organization_settings',
      'organization_closure_days',
      'time_account_policies',
      'time_account_policy_assignments',
    ] as const)
      expect(TIME_PERIOD_DETAIL_LIVE_TABLES).toContain(table);
  });

  test('every table is published', () => {
    for (const table of TIME_PERIOD_DETAIL_LIVE_TABLES) expect(REALTIME_TABLES).toContain(table);
  });
});

describe('Regeln & Export live tables', () => {
  test('the page re-reads when another session saves what it shows', () => {
    // Rules and their versions, assignments, openings and opening-date
    // corrections, adjustment requests and their decisions, closed months
    // (which lock opening dates), the people listed and their names (werk-flow/werkflow-planning#360).
    for (const table of [
      'time_account_policies',
      'time_account_policy_assignments',
      'time_accounts',
      'time_account_adjustment_requests',
      'time_periods',
      'employee_records',
      'profiles',
    ] as const)
      expect(TIME_ACCOUNT_SETTINGS_LIVE_TABLES).toContain(table);
    for (const table of TIME_ACCOUNT_SETTINGS_LIVE_TABLES) expect(REALTIME_TABLES).toContain(table);
  });

  test('the page subscribes to them', () => {
    // The page's syntax tree, so formatting and attribute order do not matter.
    const subscribed: string[] = [];
    const visit = (node: ts.Node): void => {
      const element = ts.isJsxSelfClosingElement(node)
        ? node
        : ts.isJsxElement(node)
          ? node.openingElement
          : null;
      if (element?.tagName.getText() === 'LiveRouteRefresh') {
        for (const attribute of element.attributes.properties) {
          if (!ts.isJsxAttribute(attribute) || attribute.name.getText() !== 'tables') continue;
          const value = attribute.initializer;
          if (value && ts.isJsxExpression(value) && value.expression)
            subscribed.push(value.expression.getText());
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(parseProductSource('app/(app)/zeiterfassung/einstellungen/page.tsx'));
    expect(subscribed).toEqual(['TIME_ACCOUNT_SETTINGS_LIVE_TABLES']);
  });
});
