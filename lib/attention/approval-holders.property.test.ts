import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolveEffectiveResponsibility } from '@/lib/responsibilities/resolution';
import { ORGANIZATION_RESPONSIBILITIES } from '@/lib/responsibilities/types';

// Property test (docs/technical/testing.md, "Property tests"). read_attention_first_sets answers no
// approvals for a person outside the office whom no assignment names and who is nobody's substitute,
// whatever the date or state of the entry (`./first-sets`), and their approval queues are then never read.
// So the rule that decides who holds an approval must never find such a person.

const PEOPLE = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'] as const;
const person = fc.constantFrom(...PEOPLE);
const day = fc.constantFrom('2026-01-01', '2026-06-01', '2026-06-02', '2026-06-03', '2027-01-01');
const responsibility = fc.constantFrom(...ORGANIZATION_RESPONSIBILITIES);
const role = fc.constantFrom('admin' as const, 'buero' as const, 'employee' as const);

const membersArbitrary = fc
  .tuple(
    ...PEOPLE.map((employeeRecordId) =>
      fc.record({
        employeeRecordId: fc.constant(employeeRecordId),
        userId: fc.constant(`user-${employeeRecordId}`),
        role,
        active: fc.boolean(),
        hasExitDate: fc.boolean(),
        hasEffectiveAccess: fc.boolean(),
      }),
    ),
  )
  .map((members) => [...members]);
const configurationsArbitrary = fc.array(
  fc.record({
    id: fc.uuid(),
    responsibility,
    mode: fc.constantFrom('role_default' as const, 'selected' as const),
    effectiveFrom: day.map((date) => `${date}T08:00:00.000Z`),
    createdAt: day.map((date) => `${date}T08:00:00.000Z`),
    assignments: fc.array(
      fc.record({
        id: fc.uuid(),
        configurationId: fc.constant('configuration'),
        employeeRecordId: person,
        source: fc.constantFrom('role_default' as const, 'direct' as const),
        roleSnapshot: fc.option(role),
      }),
      { maxLength: 3 },
    ),
  }),
  { maxLength: 4 },
);
const delegationsArbitrary = fc.array(
  fc.record({
    id: fc.uuid(),
    responsibility,
    delegatorEmployeeRecordId: person,
    substituteEmployeeRecordId: person,
    validFrom: day,
    validUntil: day,
    revokedFrom: fc.option(day),
    revokedOn: fc.option(day),
  }),
  { maxLength: 5 },
);

test('a person outside the office holds an approval only when an assignment or a delegation names them', () => {
  let namedHolders = 0;
  fc.assert(
    fc.property(
      membersArbitrary,
      configurationsArbitrary,
      delegationsArbitrary,
      (members, configurations, delegations) => {
        const named = new Set<string>([
          ...configurations.flatMap((entry) => entry.assignments.map((item) => item.employeeRecordId)),
          ...delegations.map((entry) => entry.substituteEmployeeRecordId),
        ]);
        const office = new Set<string>(
          members.filter((member) => canDoOfficeWork(member.role)).map((member) => member.employeeRecordId),
        );
        for (const asked of ORGANIZATION_RESPONSIBILITIES) {
          const { holders } = resolveEffectiveResponsibility({
            responsibility: asked,
            actionTime: '2026-06-02T10:00:00.000Z',
            businessDate: '2026-06-02',
            members,
            configurations,
            delegations,
          });
          const outside = holders.filter((holder) => !office.has(holder.employeeRecordId));
          expect(outside.filter((holder) => !named.has(holder.employeeRecordId))).toEqual([]);
          namedHolders += outside.length;
        }
      },
    ),
  );
  expect(namedHolders, 'the generated companies never let a field worker hold an approval').toBeGreaterThan(
    0,
  );
});
