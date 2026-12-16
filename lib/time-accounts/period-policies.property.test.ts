import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { addLocalDays } from '@werkflow/domain/berlin';
import { ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';
import { berlinMonth } from '@/lib/testing/time-account-arbitraries';
import {
  expectedVersionOn,
  inOwnPeriodProcess,
  monthDatesOf,
  PERIOD_ORGANIZATION,
  periodWorldArbitrary,
  seedPeriodWorld,
  versionId,
  workforceOf,
} from '@/lib/testing/fixtures/period-preparation-world';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Time accounts": each organization has one versioned default policy, plus optional
// employee-specific policies, and a day follows the policy version with the latest start on or
// before it. A person's own policy applies on the days its assignment covers.

// The properties run in a `bun test` process of their own, where the world fixture stubs the
// readers behind the module first (inOwnPeriodProcess).
const ownProcess = inOwnPeriodProcess(import.meta.path);
const { resolvePoliciesForPeriod } = await import('./period-policies');

if (ownProcess)
  describe('The policy calendar of a period', () => {
    test('gives each day the latest started version of the person’s assigned policy, else of the default', async () => {
      await fc.assert(
        fc.asyncProperty(periodWorldArbitrary, async (world) => {
          seedPeriodWorld(world);
          const people = workforceOf(world);
          const calendar = await resolvePoliciesForPeriod(
            PERIOD_ORGANIZATION,
            world.month.start,
            world.month.end,
            people.map((employee) => employee.id),
          );
          const dates = monthDatesOf(world.month);
          for (const employee of people)
            expect(dates.map((date) => calendar.get(employee.id)?.get(date)?.id ?? null)).toEqual(
              dates.map((date) => expectedVersionOn(world, employee, date)),
            );
        }),
      );
    });

    // 60 versions of 25 credit and 21 supplement rules are more rows than one response holds,
    // and a cut response reports no error (werk-flow/werkflow-planning#198).
    test('gives the version in force all its rules when the versions hold more rows than one response', async () => {
      const month = berlinMonth(2026, 6);
      const starts = Array.from({ length: 60 }, (_, index) => addLocalDays(month.start, index - 59));
      const rulesPerVersion = (count: number, rule: (index: number) => Record<string, unknown>) =>
        starts.flatMap((start) =>
          Array.from({ length: count }, (_, index) => ({
            id: `${start}-${index}`,
            organization_id: PERIOD_ORGANIZATION,
            policy_version_id: versionId('policy-default', start),
            ...rule(index),
          })),
        );
      seedPeriodWorld(
        {
          month,
          employees: [],
          defaultVersionStarts: starts,
          employeePolicyVersionStarts: { 'policy-own-1': [], 'policy-own-2': [] },
        },
        {
          time_account_policy_credit_rules: rulesPerVersion(25, () => ({
            activity_kind: 'work',
            credit_percentage: 100,
          })),
          time_account_policy_supplement_rules: rulesPerVersion(21, () => ({
            supplement_kind: 'night',
            activity_kind: 'work',
            enabled: true,
          })),
        },
      );
      const calendar = await resolvePoliciesForPeriod(PERIOD_ORGANIZATION, month.start, month.end, [
        'record-1',
      ]);
      const policy = calendar.get('record-1')?.get(month.end);
      expect(policy?.id).toBe(versionId('policy-default', month.start));
      expect(policy?.creditRules).toHaveLength(25);
      expect(policy?.supplementRules[0]?.eligibleActivityKinds).toHaveLength(21);
    });

    test('gives the latest version when a policy has more versions than one response holds', async () => {
      const month = berlinMonth(2026, 6);
      const starts = Array.from({ length: ROW_PAGE_SIZE + 1 }, (_, index) =>
        addLocalDays(month.start, index - ROW_PAGE_SIZE),
      );
      seedPeriodWorld({
        month,
        employees: [],
        defaultVersionStarts: starts,
        employeePolicyVersionStarts: { 'policy-own-1': [], 'policy-own-2': [] },
      });
      const calendar = await resolvePoliciesForPeriod(PERIOD_ORGANIZATION, month.start, month.end, [
        'record-1',
      ]);
      expect(calendar.get('record-1')?.get(month.end)?.id).toBe(versionId('policy-default', month.start));
    });

    test('keeps earlier days unchanged when policy versions are added after the month', async () => {
      await fc.assert(
        fc.asyncProperty(periodWorldArbitrary, fc.integer({ min: 1, max: 365 }), async (world, daysLater) => {
          const people = workforceOf(world);
          const read = () =>
            resolvePoliciesForPeriod(
              PERIOD_ORGANIZATION,
              world.month.start,
              world.month.end,
              people.map((employee) => employee.id),
            );
          seedPeriodWorld(world);
          const before = await read();
          const later = addLocalDays(world.month.end, daysLater);
          seedPeriodWorld({
            ...world,
            defaultVersionStarts: [...(world.defaultVersionStarts ?? []), later],
            employeePolicyVersionStarts: {
              'policy-own-1': [...world.employeePolicyVersionStarts['policy-own-1'], later],
              'policy-own-2': [...world.employeePolicyVersionStarts['policy-own-2'], later],
            },
          });
          expect(await read()).toEqual(before);
        }),
      );
    });
  });
