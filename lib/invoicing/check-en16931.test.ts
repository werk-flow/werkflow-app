// check:changed scans lib/invoicing/rules/*.{gz,xslt}
import { describe, expect, spyOn, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { logError } from '@/lib/logging';

import { calculateInvoice } from './calculate';
import { BROKEN_INVOICES } from './fixtures/broken-invoices';
import { importLoadingSaxon } from './fixtures/saxon-import';
import { REFERENCE_INVOICES, STANDARD_RATE_INVOICE } from './fixtures/reference-invoices';
import { EN16931_CII_RULES } from './rules/manifest';
import { toEn16931 } from './to-en16931';

// The core's output against the CEN EN 16931 rules, run without Java. Every
// reference invoice passes; every broken copy is refused with the rule and the
// model field at fault, so the office sees what to fix.

const sha256 = (path: string) =>
  createHash('sha256')
    .update(readFileSync(new URL(path, import.meta.url)))
    .digest('hex');

const { default: SaxonJS } = await importLoadingSaxon(() => import('saxon-js'));
const { checkEn16931, En16931CheckError } = await importLoadingSaxon(() => import('./check-en16931'));

const PRIVATE_TEXT = 'Hausverwaltung Lindenhof GmbH';

/** What the callers' `logError(label, error.cause)` writes for a check that gives no result. */
async function loggedFailure(xml: string): Promise<unknown> {
  const failure: unknown = await checkEn16931(xml).then(
    () => null,
    (error: unknown) => error,
  );
  if (!(failure instanceof En16931CheckError)) throw new Error('the check gave a result');
  const log = spyOn(console, 'error').mockImplementation(() => {});
  try {
    logError('rule check unavailable', failure.cause);
    expect(JSON.stringify(log.mock.calls)).not.toContain(PRIVATE_TEXT);
    return log.mock.calls[0]?.[1];
  } finally {
    log.mockRestore();
  }
}

describe('checkEn16931', () => {
  test('the compiled rules are the recorded compilation of the vendored CEN release', () => {
    expect(sha256('./rules/EN16931-CII-validation.xslt')).toBe(EN16931_CII_RULES.xsltSha256);
    expect(sha256('./rules/en16931-cii.sef.json.gz')).toBe(EN16931_CII_RULES.sefGzipSha256);
  });

  for (const [name, draft] of Object.entries(REFERENCE_INVOICES)) {
    test(`the reference invoice ${name} passes every EN 16931 rule`, async () => {
      const check = await checkEn16931(toEn16931(calculateInvoice(draft)));
      expect(check.errors).toEqual([]);
      expect(check.valid).toBe(true);
      expect(check.rulesRelease).toBe(EN16931_CII_RULES.release);
    });
  }

  for (const broken of BROKEN_INVOICES) {
    test(`refuses ${broken.case} with ${broken.expected.ruleId} at ${broken.expected.field}`, async () => {
      const xml = toEn16931(calculateInvoice(broken.draft));
      const tampered = broken.tamper ? broken.tamper(xml) : xml;
      expect(tampered).not.toBe(broken.tamper ? xml : '');
      const check = await checkEn16931(tampered);
      expect(check.valid).toBe(false);
      expect(check.errors.map(({ ruleId, field }) => ({ ruleId, field }))).toContainEqual(broken.expected);
    });
  }

  test('a missing transform report refuses the check with a typed error before XPath reads it', async () => {
    const transform = spyOn(SaxonJS, 'transform').mockResolvedValue({ principalResult: undefined });
    const xpath = spyOn(SaxonJS.XPath, 'evaluate');
    try {
      await expect(checkEn16931(toEn16931(calculateInvoice(STANDARD_RATE_INVOICE)))).rejects.toMatchObject({
        name: 'En16931CheckError',
        code: 'en16931_check_unavailable',
      });
      expect(xpath).not.toHaveBeenCalled();
    } finally {
      transform.mockRestore();
      xpath.mockRestore();
    }
  });

  test('a transform exception becomes a typed check failure', async () => {
    const cause = Object.assign(new Error('missing context'), { code: 'XPDY0002' });
    const transform = spyOn(SaxonJS, 'transform').mockRejectedValue(cause);
    try {
      await expect(checkEn16931('<Invoice/>')).rejects.toMatchObject({
        name: 'En16931CheckError',
        code: 'en16931_check_unavailable',
        cause: { code: 'en16931_transform_failed:XPDY0002', cause },
      });
    } finally {
      transform.mockRestore();
    }
  });

  describe('a check without a result logs the stage that failed, and nothing of the invoice', () => {
    const name = 'En16931StageError';
    const invoice = toEn16931(calculateInvoice(STANDARD_RATE_INVOICE));

    test('an empty source', async () => {
      expect(await loggedFailure(' ')).toEqual({ name, code: 'en16931_source_empty' });
    });

    test('rules that are missing or not the recorded ones', () => {
      const folder = mkdtempSync(join(tmpdir(), 'en16931-rules-'));
      const loggedIn = () => {
        const script = join(import.meta.dir, '../testing/fixtures/en16931-check-failure.ts');
        const env = { ...process.env, FORCE_COLOR: '0' };
        const { stderr } = spawnSync(process.execPath, [script], { cwd: folder, encoding: 'utf8', env });
        return /code: "([^"]*)"/.exec(stderr)?.[1] ?? stderr;
      };
      try {
        expect(loggedIn()).toBe('en16931_rules_unreadable:ENOENT');
        mkdirSync(join(folder, 'lib/invoicing/rules'), { recursive: true });
        writeFileSync(join(folder, 'lib/invoicing/rules/en16931-cii.sef.json.gz'), 'other rules');
        expect(loggedIn()).toBe('en16931_rules_mismatch');
      } finally {
        rmSync(folder, { recursive: true });
      }
    });

    test('XML the engine cannot parse, with the code of the engine', async () => {
      expect(await loggedFailure(`<rsm:CrossIndustryInvoice>${PRIVATE_TEXT}`)).toEqual({
        name,
        code: 'en16931_transform_failed:FODC0002',
      });
    });

    test('an engine code that is free text stays out of the log', async () => {
      const transform = spyOn(SaxonJS, 'transform').mockRejectedValue({
        code: PRIVATE_TEXT,
        message: PRIVATE_TEXT,
      });
      try {
        expect(await loggedFailure(invoice)).toEqual({ name, code: 'en16931_transform_failed' });
      } finally {
        transform.mockRestore();
      }
    });

    test('a transform without a report', async () => {
      const transform = spyOn(SaxonJS, 'transform').mockResolvedValue({ principalResult: null });
      try {
        expect(await loggedFailure(invoice)).toEqual({ name, code: 'en16931_report_missing' });
      } finally {
        transform.mockRestore();
      }
    });

    test('a report that never saw an invoice', async () => {
      expect(await loggedFailure(`<Invoice>${PRIVATE_TEXT}</Invoice>`)).toEqual({
        name,
        code: 'en16931_invoice_missing',
      });
    });

    test('a report of an unknown shape', async () => {
      const xpath = spyOn(SaxonJS.XPath, 'evaluate').mockReturnValueOnce(1).mockReturnValueOnce(PRIVATE_TEXT);
      try {
        expect(await loggedFailure(invoice)).toEqual({ name, code: 'en16931_report_unreadable' });
      } finally {
        xpath.mockRestore();
      }
    });
  });

  test('concurrent checks of different invoices keep their complete reports', async () => {
    const brokenXml = BROKEN_INVOICES.slice(0, 2).map((broken) => {
      const xml = toEn16931(calculateInvoice(broken.draft));
      return broken.tamper ? broken.tamper(xml) : xml;
    });
    expect(brokenXml).toHaveLength(2);
    const xmls = [toEn16931(calculateInvoice(STANDARD_RATE_INVOICE)), ...brokenXml];
    const sequential = [];
    for (const xml of xmls) sequential.push(await checkEn16931(xml));
    expect(sequential[0]?.valid).toBe(true);
    expect(sequential[1]?.valid).toBe(false);
    expect(sequential[2]?.valid).toBe(false);
    expect(sequential[1]).not.toEqual(sequential[2]);
    expect(await Promise.all(xmls.map((xml) => checkEn16931(xml)))).toEqual(sequential);
  });

  test('XML the rules cannot read is never valid', async () => {
    await expect(checkEn16931('')).rejects.toMatchObject({ name: 'En16931CheckError' });
    await expect(checkEn16931('  ')).rejects.toMatchObject({ name: 'En16931CheckError' });
    await expect(checkEn16931('<Invoice xmlns="urn:example:not-cii"/>')).rejects.toThrow();
    await expect(checkEn16931('<rsm:CrossIndustryInvoice')).rejects.toThrow();
    // A fragment fires element rules but is no invoice.
    await expect(
      checkEn16931(
        '<ram:ChargeAmount xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100">1.00</ram:ChargeAmount>',
      ),
    ).rejects.toThrow();
  });
});
