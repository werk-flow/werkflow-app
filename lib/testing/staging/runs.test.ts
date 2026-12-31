// A staging journey's cleanup removes only rows that carry a run's marks, and the kit prints ids and
// states only. Every id and value here is made up.
import { describe, expect, test } from 'bun:test';

import {
  keepsRetired,
  mayMark,
  StagingFailure,
  actorRunId,
  factLine,
  failureText,
  isMemberRole,
  namedStep,
  namesOneRun,
  newRunId,
  originsFact,
  redact,
  retentionRefusals,
  retireReason,
  retiredAs,
  runActorEmail,
  runActorsQuery,
  runMemberEmail,
  runOrganizationName,
  selectRuns,
  sweepPlan,
  type ActorRow,
  type OrganizationRow,
} from './runs';

const NOW = new Date('2026-11-26T16:00:00Z');
const OLD = '2026-11-25T15:00:00Z';
const FRESH = '2026-11-26T10:00:00Z';
const RUN = '20261125-1500-a1b2c3';
const OTHER_RUN = '20261126-1000-d4e5f6';
const LEGACY_ADMIN = `agent+${RUN}@werkflow-agents.test`;

const actor = (id: string, runId: string, createdAt: string): ActorRow => ({
  id,
  email: runActorEmail(runId),
  createdAt,
  runMarker: runId,
  retiredMarker: null,
});
const organization = (id: string, name: string, adminId: string): OrganizationRow => ({ id, name, adminId });

test('a run id names its UTC minute and six hex digits, and refuses less randomness', () => {
  expect(newRunId(NOW, 'A1B2C3D4')).toBe('20261126-1600-a1b2c3');
  expect(() => newRunId(NOW, 'a1b2')).toThrow();
  expect(() => newRunId(NOW, 'zzzzzz')).toThrow();
  expect(runOrganizationName(RUN)).toBe('Agenten-Test 20261125-1500-a1b2c3');
});

describe('actor addresses', () => {
  test('billing mail goes to a simulated Admin address unique to the run', () => {
    expect(runActorEmail(RUN)).toBe(`delivered+agent-admin-${RUN}@resend.dev`);
    expect(runActorEmail(OTHER_RUN)).not.toBe(runActorEmail(RUN));
    expect(() => runActorEmail('not-a-run')).toThrow(StagingFailure);
    expect(actorRunId(runActorEmail(RUN))).toBe(RUN);
    expect(isMemberRole('admin')).toBe(false);
  });

  test("an invited member gets Resend's simulated delivery address, one per run and role", () => {
    expect(runMemberEmail(RUN, 'buero')).toBe('delivered+agent-buero-20261125-1500-a1b2c3@resend.dev');
    expect(runMemberEmail(RUN, 'employee')).toBe('delivered+agent-employee-20261125-1500-a1b2c3@resend.dev');
    expect(runMemberEmail(OTHER_RUN, 'buero')).not.toBe(runMemberEmail(RUN, 'buero'));
    expect(() => runMemberEmail('not-a-run', 'buero')).toThrow(StagingFailure);
    for (const role of ['buero', 'employee'] as const)
      expect(actorRunId(runMemberEmail(RUN, role))).toBe(RUN);
  });

  test('no other address names a run: plain simulated addresses, other labels, other roles or domains', () => {
    for (const email of [
      'delivered@resend.dev',
      `delivered+gg-${RUN}@resend.dev`,
      `delivered+agent-owner-${RUN}@resend.dev`,
      `extra-delivered+agent-admin-${RUN}@resend.dev`,
      `delivered+agent-admin-${RUN}@resend.dev.example`,
      `delivered+agent-admin-${RUN}0@resend.dev`,
      `${LEGACY_ADMIN}.example`,
      `agent+${RUN}0@werkflow-agents.test`,
      `delivered+agent-buero-${RUN}@resend.dev.example`,
      `bounced+agent-buero-${RUN}@resend.dev`,
      `delivered+agent-buero-${RUN}@werkflow-agents.test`,
      `agent+${RUN}@resend.dev`,
      'delivered+agent-buero-20261125-1500-a1b2c@resend.dev',
    ])
      expect(actorRunId(email), email).toBeNull();
  });

  test('staging cleanup reads only users whose run address matches their own marker', () => {
    const { query, parameters } = runActorsQuery();
    // Each parameter is one run address with `{run}`, which the query fills with the user's own marker.
    expect(parameters.map((address) => address.replace('{run}', RUN)).sort()).toEqual([
      LEGACY_ADMIN,
      runActorEmail(RUN),
      runMemberEmail(RUN, 'buero'),
      runMemberEmail(RUN, 'employee'),
    ]);
    for (const [index] of parameters.entries())
      expect(query).toContain(`replace($${index + 1}, '{run}', run.marker)`);
    expect(query).toContain("run.marker ~ '^20[0-9]{6}-[0-9]{4}-[0-9a-f]{6}$' and email in (");
    // No pattern match: an unmarked look-alike address never leaves the database.
    expect(query).not.toContain(' like ');
  });

  test('solo cleanup requires the exact new Admin address and its own valid marker', () => {
    const { query, parameters } = runActorsQuery(RUN);
    const email = `delivered+agent-admin-${RUN}@resend.dev`;
    expect(parameters.toSorted()).toEqual([RUN, email]);
    expect(query).toContain(
      `where run.marker = $${parameters.indexOf(RUN) + 1} and email = $${parameters.indexOf(email) + 1}`,
    );
    expect(() => runActorsQuery('not-a-run')).toThrow(StagingFailure);
  });
});

describe('cleanup selection', () => {
  const actors = [
    actor('actor-old', RUN, OLD),
    actor('actor-fresh', OTHER_RUN, FRESH),
    // A real person on staging, whatever their address looks like.
    {
      id: 'person',
      email: 'agent@werkflow-agents.test',
      createdAt: OLD,
      runMarker: null,
      retiredMarker: null,
    },
    {
      id: 'partner',
      email: `agent+${RUN}@partner.example`,
      createdAt: OLD,
      runMarker: RUN,
      retiredMarker: null,
    },
  ];
  const organizations = [
    organization('org-run', runOrganizationName(RUN), 'actor-old'),
    organization('org-fresh', runOrganizationName(OTHER_RUN), 'actor-fresh'),
    // Named like a run, but administered by someone else: never selected.
    organization('org-foreign-admin', runOrganizationName(RUN), 'person'),
    // The run's actor administers it, but its name carries another run or none.
    organization('org-other-name', runOrganizationName(OTHER_RUN), 'actor-old'),
    organization('org-partner', 'Willert Haustechnik', 'actor-old'),
  ];

  test('the stale sweep takes runs whose actor is older than a day, with their own organizations', () => {
    expect(selectRuns(actors, organizations, null, NOW)).toEqual([
      { runId: RUN, actorId: 'actor-old', organizationIds: ['org-run'], retired: null },
    ]);
  });

  test("a run's own cleanup takes that run at any age, and nothing else", () => {
    expect(selectRuns(actors, organizations, OTHER_RUN, NOW)).toEqual([
      { runId: OTHER_RUN, actorId: 'actor-fresh', organizationIds: ['org-fresh'], retired: null },
    ]);
    expect(selectRuns(actors, organizations, '20261126-1200-000000', NOW)).toEqual([]);
  });

  test('only an exact Admin address with its own marker qualifies for normal cleanup, including older runs', () => {
    for (const email of [runActorEmail(RUN), LEGACY_ADMIN]) {
      const admin = { ...actor('actor-old', RUN, OLD), email };
      const candidates = [
        admin,
        { ...admin, id: 'unmarked', runMarker: null },
        { ...admin, id: 'wrong-marker', runMarker: OTHER_RUN },
        { ...admin, email: `${email}.example` },
        { ...admin, email: email.replace(RUN, 'bad'), runMarker: 'bad' },
      ];
      for (const scope of [null, RUN])
        expect(selectRuns(candidates, organizations, scope, NOW)).toEqual([
          { runId: RUN, actorId: 'actor-old', organizationIds: ['org-run'], retired: null },
        ]);
    }
  });

  test("a run's member is selected by its simulated address and marker, never without the marker", () => {
    const member = {
      id: 'member',
      email: runMemberEmail(OTHER_RUN, 'buero'),
      createdAt: FRESH,
      runMarker: OTHER_RUN,
      retiredMarker: null,
    };
    const unmarked = { ...member, id: 'unmarked', runMarker: null };
    expect(selectRuns([member, unmarked], organizations, OTHER_RUN, NOW)).toEqual([
      { runId: OTHER_RUN, actorId: 'member', organizationIds: [], retired: null },
    ]);
  });

  test("a journey's own cleanup leaves another actor that drew the same run id for another role", () => {
    const kept = { ...actor('other-admin', RUN, OLD), retiredMarker: 'owner_test' };
    const own = { ...actor('own-member', RUN, OLD), email: runMemberEmail(RUN, 'buero') };
    const selected = selectRuns([kept, own], [], RUN, NOW, 'own-member');
    expect(selected.map((run) => run.actorId)).toEqual(['own-member']);
  });

  test("a cleanup by a run id two actors drew leaves the owner's test business", () => {
    const kept = { ...actor('owner-member', RUN, OLD), email: runMemberEmail(RUN, 'buero') };
    const selected = selectRuns(
      [actor('admin', RUN, OLD), { ...kept, retiredMarker: 'owner_test' }],
      [],
      RUN,
      NOW,
    );
    const plan = sweepPlan(selected, namesOneRun(RUN, selected));
    expect(plan.clean.map((run) => run.actorId)).toEqual(['admin']);
    expect(plan.retired.map((run) => run.actorId)).toEqual(['owner-member']);
    expect(namesOneRun(RUN, selected.slice(0, 1))).toBe(true);
    expect(namesOneRun(null, selected.slice(0, 1))).toBe(false);
  });

  test('an actor with an unreadable creation time stays', () => {
    expect(selectRuns([actor('actor-odd', RUN, 'yesterday')], organizations, null, NOW)).toEqual([]);
  });
});

describe('retirement', () => {
  test("the app's one refusal for recorded working time retires the run", () => {
    expect(retireReason(retentionRefusals('has_time_records'))).toBe('has_time_records');
  });

  test('any other refusal, alone or beside it, fails the cleanup instead', () => {
    for (const attribute of [
      'has_retained_documents',
      'has_time_records has_retained_documents',
      'has_retained_documents has_time_records',
      'has_time_records_soon',
      'HAS_TIME_RECORDS',
    ])
      expect(retireReason(retentionRefusals(attribute)), attribute).toBeNull();
  });

  test('a dialog that names no refusal retires nothing', () => {
    expect(retentionRefusals(null)).toEqual([]);
    expect(retentionRefusals('')).toEqual([]);
    expect(retireReason([])).toBeNull();
  });

  const retired = { ...actor('actor-retired', RUN, OLD), retiredMarker: 'has_time_records' };
  const stale = actor('actor-stale', '20261125-1400-0a0b0c', OLD);
  const member = {
    ...actor('member-retired', RUN, OLD),
    email: runMemberEmail(RUN, 'employee'),
    retiredMarker: 'has_time_records',
  };
  const organizations = [organization('org-kept', runOrganizationName(RUN), 'actor-retired')];

  test('a retired run is skipped by the sweep and by its own cleanup, and every other run is cleaned', () => {
    const plan = sweepPlan(selectRuns([member, stale, retired], organizations, null, NOW), false);
    expect(plan.clean).toEqual([
      { runId: '20261125-1400-0a0b0c', actorId: 'actor-stale', organizationIds: [], retired: null },
    ]);
    expect(plan.retired).toEqual([
      { runId: RUN, actorId: 'member-retired', organizationIds: [], retired: 'has_time_records' },
      { runId: RUN, actorId: 'actor-retired', organizationIds: ['org-kept'], retired: 'has_time_records' },
    ]);
    expect(sweepPlan(selectRuns([retired], organizations, RUN, NOW), true).clean).toEqual([]);
  });

  test("the owner's test business outlives every sweep and goes when a cleanup names its run", () => {
    const kept = { ...retired, retiredMarker: 'owner_test' };
    const swept = sweepPlan(selectRuns([kept], organizations, null, NOW), false);
    expect(swept.clean).toEqual([]);
    expect(swept.retired.map((run) => run.retired)).toEqual(['owner_test']);
    const named = sweepPlan(selectRuns([kept], organizations, RUN, NOW), true);
    expect(named.clean.map((run) => run.actorId)).toEqual(['actor-retired']);
    expect(named.retired).toEqual([]);
  });

  test('a named cleanup still leaves a run with recorded time or an unknown mark', () => {
    for (const reason of ['has_time_records', 'unknown'] as const)
      expect(keepsRetired(reason, true)).toBe(true);
    expect(keepsRetired(null, false)).toBe(false);
  });

  test("the owner's test mark never lifts a mark that a named cleanup keeps", () => {
    expect(mayMark('has_time_records', 'owner_test')).toBe(false);
    expect(mayMark('something else', 'owner_test')).toBe(false);
    expect(mayMark(undefined, 'owner_test')).toBe(true);
    expect(mayMark('owner_test', 'has_time_records')).toBe(true);
  });

  test("an actor's metadata without a retired marker leaves its run unretired", () => {
    expect(retiredAs(undefined)).toBeNull();
    expect(retiredAs(null)).toBeNull();
    expect(retiredAs('has_time_records')).toBe('has_time_records');
    expect(retiredAs(true)).toBe('unknown');
  });

  test('a retired marker of any other value still keeps the run retired, printed as unknown', () => {
    const odd = { ...retired, retiredMarker: 'something else' };
    expect(selectRuns([odd], organizations, null, NOW)).toEqual([
      { runId: RUN, actorId: 'actor-retired', organizationIds: ['org-kept'], retired: 'unknown' },
    ]);
  });

  test("the sweep cleans an Admin's run before its members'", () => {
    const admin = actor('admin', RUN, OLD);
    const plain = { ...actor('member', RUN, OLD), email: runMemberEmail(RUN, 'buero') };
    const orgs = [organization('org-run', runOrganizationName(RUN), 'admin')];
    expect(
      sweepPlan(selectRuns([plain, admin], orgs, null, NOW), false).clean.map((run) => run.actorId),
    ).toEqual(['admin', 'member']);
  });
});

describe('printing', () => {
  test('refused origins print as one bounded fact, however long or key-shaped a host is', () => {
    const long = `https://${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}`;
    const keyShaped = 'https://sbp-cdn.example';
    for (const origins of [[long], [keyShaped], ['https://pay.google.com', long, keyShaped]]) {
      const fact = originsFact(origins, []);
      expect(fact.length).toBeLessThanOrEqual(240);
      expect(() => factLine('blocked', { origins: fact })).not.toThrow();
    }
    expect(originsFact(['https://pay.google.com', 'https://maps.googleapis.com'], [])).toBe(
      'https://pay.google.com,https://maps.googleapis.com',
    );
  });

  test('a failure line loses every secret, key-shaped word and address', () => {
    const password = 'MadeUpPassword-Aa1';
    const line = redact(
      `fill ${password} for agent+x@werkflow-agents.test with sb_secret_MadeUp_123 and rk_test_MadeUp and MadeUpBypassSecret0123456789abcd`,
      [password, 'MadeUpBypassSecret0123456789abcd'],
    );
    expect(line).toBe('fill [redacted] for [address] with [redacted] and [redacted] and [redacted]');
  });

  test("a failure line is one short line without a URL's query, and redacting it again changes nothing", () => {
    const line = redact(
      'page.goto: net::ERR at https://werkflow.example/auth/callback?code=made-up#token=x\n  call log: payer details',
      [],
    );
    expect(line).toBe('page.goto: net::ERR at https://werkflow.example/auth/callback?[redacted]');
    const long = redact('x'.repeat(500), []);
    expect(long).toHaveLength(240);
    expect(redact(long, [])).toBe(long);
  });

  test("a browser's or provider's error prints as its action and kind only, the kit's own words redacted", () => {
    const timeout = new Error(
      'locator.click: Timeout 30000ms exceeded.\nCall log:\n  - x-vercel-protection-bypass: made-up',
    );
    timeout.name = 'TimeoutError';
    expect(failureText(timeout, [])).toBe('locator.click failed (TimeoutError)');
    expect(
      failureText(new Error('page.goto: net::ERR_FAILED at https://werkflow.example/private/path'), []),
    ).toBe('page.goto failed (Error)');
    expect(
      failureText(new Error('expect(page).toHaveURL(expected) failed\n\nReceived: https://x.example/a'), []),
    ).toBe('expect(page).toHaveURL failed (Error)');
    expect(failureText(new Error('evaluate: Execution context was destroyed'), [])).toBe(
      'evaluate failed (Error)',
    );
    expect(failureText(new SyntaxError('JSON Parse error: Unexpected identifier "Payer"'), [])).toBe(
      'SyntaxError',
    );
    expect(failureText('a string', [])).toBe('unknown failure');
    expect(
      failureText(new StagingFailure('The staging query answered 500 for MadeUpPassword-Aa1.'), [
        'MadeUpPassword-Aa1',
      ]),
    ).toBe('The staging query answered 500 for [redacted].');
  });

  test('a named step fails with its name and the browser action, never the error text', async () => {
    const wait = new Error(
      'expect(page).toHaveURL(expected) failed\n\nReceived: https://checkout.example/c/pay/cs_test_made_up#x',
    );
    wait.name = 'TimeoutError';
    const failure = await namedStep('returned to staging', () => Promise.reject(wait)).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(StagingFailure);
    expect(failureText(failure, [])).toBe(
      'returned to staging: expect(page).toHaveURL failed (TimeoutError)',
    );
    expect(await namedStep('loaded', () => Promise.resolve('cs_test_made_up'))).toBe('cs_test_made_up');
  });

  test('a fact line refuses a value that holds one of the run secrets', () => {
    expect(() =>
      factLine('bypass', { header: 'MadeUpBypassSecret0123456789abcd' }, [
        'MadeUpBypassSecret0123456789abcd',
      ]),
    ).toThrow(/ids and states only/);
  });

  test('a fact line holds ids and states, and refuses an address or a key', () => {
    expect(factLine('dashboard shown', { organization: 'org-1', livemode: false, attempts: 2 })).toBe(
      '[staging] dashboard shown: organization=org-1 livemode=false attempts=2',
    );
    expect(factLine('run')).toBe('[staging] run');
    for (const email of [runActorEmail(RUN), LEGACY_ADMIN, runMemberEmail(RUN, 'buero')]) {
      expect(() => factLine('actor', { email })).toThrow(/ids and states only/);
      expect(failureText(new StagingFailure(`actor ${email}`), [])).toBe('actor [address]');
    }
    expect(() => factLine('key', { value: 'sbp_0a0a0a0a0a' })).toThrow(/ids and states only/);
  });
});

test('photo link fragments, raw tokens and passwords cannot enter printed facts or failures', () => {
  const token = 'a'.repeat(43);
  const link = `https://example.test/fotos#${token}`;
  const password = 'Synthetic-password';
  const secrets = [token, password];
  for (const value of [link, token, password]) {
    expect(() => factLine('link', { value }, secrets)).toThrow();
    expect(() => factLine(value, {}, secrets)).toThrow();
    expect(() => factLine('link', { [value]: 'hidden' }, secrets)).toThrow();
    expect(failureText(new StagingFailure(value), secrets)).not.toContain(value);
  }
  expect(failureText(new Error(`${token}: provider body`), secrets)).toBe('[redacted] failed (Error)');
  expect(failureText(new Error(`page.goto: ${link} provider body`), secrets)).toBe(
    'page.goto failed (Error)',
  );
});
