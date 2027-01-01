// check:changed scans supabase/config.toml supabase/templates/*_notification.html
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  ADVISOR_EXCEPTIONS,
  AUTH_POSTURE,
  ENABLED_AUTH_SWITCHES,
  HOSTED_ADVISOR_EXCEPTIONS,
  advisorProblems,
  authConfigProblems,
  cliAdvisorResponseSchema,
} from './supabase-project-checks';

function reviewedConfig(): Record<string, unknown> {
  const config: Record<string, unknown> = {
    site_url: 'https://app.example.test',
    uri_allow_list: 'http://localhost:3000,https://preview.example.test/**',
    external_google_enabled: false,
    hook_send_email_enabled: false,
  };
  for (const [key, expectation] of Object.entries(AUTH_POSTURE)) config[key] = expectation.value;
  for (const key of Object.keys(ENABLED_AUTH_SWITCHES)) config[key] = true;
  return config;
}

function lint(name: string, level: 'ERROR' | 'WARN' | 'INFO', categories: string[], cacheKey: string) {
  return {
    name,
    level,
    categories,
    detail: 'Table \\`public.' + cacheKey + '\\` probe',
    cache_key: cacheKey,
  };
}

const reviewedLints = Object.keys(ADVISOR_EXCEPTIONS).map((key) =>
  lint('multiple_permissive_policies', 'WARN', ['PERFORMANCE'], key),
);

describe('Auth configuration posture', () => {
  test('the reviewed posture passes', () => {
    expect(authConfigProblems(reviewedConfig())).toEqual([]);
  });

  for (const event of ['password_changed', 'email_changed']) {
    test(`${event} notifications cannot be disabled or omitted`, () => {
      const key = `mailer_notifications_${event}_enabled`;
      const config = reviewedConfig();
      config[key] = false;
      expect(authConfigProblems(config)).toEqual([`${key}: expected true, found false.`]);
      delete config[key];
      expect(authConfigProblems(config)).toEqual([`${key}: expected true, found missing.`]);
    });

    test(`local ${event} mail gives advice without a link or template data`, () => {
      const root = resolve(import.meta.dir, '../..');
      const config = Bun.TOML.parse(readFileSync(resolve(root, 'supabase/config.toml'), 'utf8'));
      const path = `./supabase/templates/${event}_notification.html`;
      expect(config).toMatchObject({
        auth: { email: { notification: { [event]: { enabled: true, content_path: path } } } },
      });
      const body = readFileSync(resolve(root, path), 'utf8');
      expect(body).toContain('Admin');
      expect(body).not.toMatch(/{{|<a\b|href|https?:/i);
    });
  }

  test('a weakened setting fails and names the key', () => {
    const config = { ...reviewedConfig(), mailer_autoconfirm: true, password_min_length: 6 };
    expect(authConfigProblems(config)).toEqual([
      'mailer_autoconfirm: expected false, found true.',
      'password_min_length: expected 8, found 6.',
    ]);
  });

  test('a missing reviewed key fails instead of passing silently', () => {
    const config = reviewedConfig();
    delete config.jwt_exp;
    expect(authConfigProblems(config)).toEqual(['jwt_exp: expected 3600, found missing.']);
  });

  test('a new sign-in method or hook fails until a reviewed entry allows it', () => {
    const config = { ...reviewedConfig(), external_google_enabled: true, hook_send_email_enabled: true };
    expect(authConfigProblems(config)).toEqual([
      'external_google_enabled: is on, but no reviewed entry allows it.',
      'hook_send_email_enabled: is on, but no reviewed entry allows it.',
    ]);
  });

  test('a redirect to a wildcard host or plain http fails', () => {
    const config = {
      ...reviewedConfig(),
      uri_allow_list: 'https://*.example.test,https://app-*.example.test,http://example.test',
    };
    expect(authConfigProblems(config)).toEqual([
      'redirect https://*.example.test: must be an https origin or localhost, never a wildcard host.',
      'redirect https://app-*.example.test: must be an https origin or localhost, never a wildcard host.',
      'redirect http://example.test: must be an https origin or localhost, never a wildcard host.',
    ]);
  });

  test('a secret value never reaches a problem message', () => {
    const config = { ...reviewedConfig(), smtp_pass: 'probe-secret-value', jwt_exp: 7200 };
    expect(authConfigProblems(config).join('\n')).not.toContain('probe-secret-value');
  });
});

describe('Supabase advisors', () => {
  test('school days has a reviewed exception without accepting other multiple-policy findings', () => {
    const schoolDays = lint(
      'multiple_permissive_policies',
      'WARN',
      ['PERFORMANCE'],
      'multiple_permissive_policies_public_school_days_authenticated_SELECT',
    );
    const otherTable = lint(
      'multiple_permissive_policies',
      'WARN',
      ['PERFORMANCE'],
      'multiple_permissive_policies_public_probe_authenticated_SELECT',
    );
    expect(advisorProblems([...reviewedLints, schoolDays])).toEqual([]);
    expect(advisorProblems([...reviewedLints, schoolDays, otherTable])).toEqual([
      'WARN multiple_permissive_policies: Table `public.multiple_permissive_policies_public_probe_authenticated_SELECT` probe (multiple_permissive_policies_public_probe_authenticated_SELECT)',
    ]);
  });

  test('reviewed exceptions and accepted INFO lints pass', () => {
    const lints = [
      ...reviewedLints,
      lint('rls_enabled_no_policy', 'INFO', ['SECURITY'], 'rls_enabled_no_policy_public_probe'),
      lint('unused_index', 'INFO', ['PERFORMANCE'], 'unused_index_public_probe'),
    ];
    expect(advisorProblems(lints)).toEqual([]);
  });

  test('an unreviewed WARN or ERROR fails with its detail', () => {
    const lints = [
      ...reviewedLints,
      lint('duplicate_index', 'WARN', ['PERFORMANCE'], 'duplicate_index_probe'),
    ];
    expect(advisorProblems(lints)).toEqual([
      'WARN duplicate_index: Table `public.duplicate_index_probe` probe (duplicate_index_probe)',
    ]);
  });

  test('without detail a finding names its level and lint, never the advisor text or key', () => {
    const lints = [
      ...reviewedLints,
      lint('duplicate_index', 'WARN', ['PERFORMANCE'], 'duplicate_index_probe'),
    ];
    const problems = advisorProblems(lints, undefined, { detail: false });
    expect(problems).toEqual(['WARN duplicate_index']);
  });

  test('a security INFO lint outside the accepted names fails', () => {
    const lints = [...reviewedLints, lint('auth_users_exposed', 'INFO', ['SECURITY'], 'auth_users_probe')];
    expect(advisorProblems(lints)).toHaveLength(1);
  });

  test('an exception the advisor no longer reports fails as stale', () => {
    expect(advisorProblems(reviewedLints.slice(1))).toEqual([
      `stale advisor exception ${reviewedLints[0]?.cache_key}: the advisor no longer reports it.`,
    ]);
  });

  test('the accepted code length passes on a hosted project only, and fails once it is stale', () => {
    const shortCode = lint('auth_otp_short_length', 'WARN', ['SECURITY'], 'auth_otp_short_length');
    expect(advisorProblems([...reviewedLints, shortCode], HOSTED_ADVISOR_EXCEPTIONS)).toEqual([]);
    expect(advisorProblems([...reviewedLints, shortCode])).toHaveLength(1);
    expect(advisorProblems(reviewedLints, HOSTED_ADVISOR_EXCEPTIONS)).toEqual([
      'stale advisor exception auth_otp_short_length: the advisor no longer reports it.',
    ]);
  });

  test("the CLI's camelCase cacheKey reaches the check as the cache key", () => {
    const output = {
      message: 'db advisors',
      results: [
        {
          name: 'duplicate_index',
          title: 'Duplicate Index',
          level: 'WARN',
          categories: ['PERFORMANCE'],
          detail: 'Table \\`public.probe\\` has duplicates',
          metadata: { name: 'probe' },
          cacheKey: 'duplicate_index_probe',
        },
      ],
    };
    const { results } = cliAdvisorResponseSchema.parse(output);
    expect(advisorProblems([...reviewedLints, ...results])).toEqual([
      'WARN duplicate_index: Table `public.probe` has duplicates (duplicate_index_probe)',
    ]);
  });

  test('CLI output without a cache key is refused, never read as no finding', () => {
    const output = { results: [{ name: 'duplicate_index', level: 'WARN', categories: [], detail: '' }] };
    expect(cliAdvisorResponseSchema.safeParse(output).success).toBe(false);
  });
});
