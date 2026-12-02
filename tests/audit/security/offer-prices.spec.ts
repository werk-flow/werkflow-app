import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServerClient } from '@supabase/ssr';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { testSupabaseClientOptions } from '../../golden/support/client-options';
import {
  convertPricedOffer,
  PRICED_OFFER_CENTS,
  PRICED_OFFER_MARGIN_PERMILLE,
  PRICED_OFFER_SCOPE,
  seedPricedAcceptedOffer,
  seedProjectLead,
} from '../../golden/support/db/offer-conversions';
import { seedJobAssignment } from '../../golden/support/db/work';
import { requireEnv } from '../../golden/support/env';
import { expectFieldScopePosition, workScope } from '../../golden/support/steps/offer-conversion';
import { searchEverywhere, searchHit } from '../../golden/support/steps/search';
import { textInDom } from '../../golden/support/steps/shared';

// The epic's admin clause (werk-flow/werkflow-planning#16, #632): an offer's
// costs, margins, sale prices, Nachlass and Zuschlag never reach the field.
// The world's employee is assigned to the job one priced offer became and
// leads the project another became. In that session, the pages, the actions
// they call and every table and view of the Data API answer none of the
// offer's amounts, while the field reads the scope as text, quantity and unit.
// The offers' PDFs open for the office and not for the employee through the
// viewer's own read. Below the browser: lib/orders/field-scope.test.ts (the
// priceless type), supabase/tests/offer_conversion.sql (grants and values per
// column) and lib/testing/fixtures/offer-sending-boundaries.ts (the PDF's
// signed URL).

/** The amounts of the offer as a number of cents, as euros, and as the screens print them. */
const PRICE_PATTERNS = PRICED_OFFER_CENTS.flatMap((cents) => {
  const euros = cents / 100;
  const german = euros.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return [
    new RegExp(`(?<![0-9a-fA-F])${cents}(?![0-9a-fA-F])`),
    new RegExp(`(?<![0-9.,])${euros.toFixed(2).replace('.', '\\.')}(?![0-9])`),
    new RegExp(`(?<![0-9.,])${german.replaceAll('.', '\\.')}(?![0-9])`),
  ];
});

/** The offer's margin rates as „Kalkulation“ prints them („47,8 %“), and any margin value under its key. */
const MARGIN_PATTERNS = [
  ...PRICED_OFFER_MARGIN_PERMILLE.map(
    (permille) => new RegExp(`(?<![0-9.,])${String(permille / 10).replace('.', ',')}\\s?%`),
  ),
  // Plain JSON, or escaped as Next.js embeds a page's payload in its HTML.
  /\\?"[a-z_]*margin[a-z_]*\\?"\s*:\s*-?[0-9]/i,
];

/**
 * Each price, cost or margin of the offer, the name of its Nachlass or
 * Zuschlag, and each of the office's ids (an offer's or its PDF's) that `text` holds.
 */
function leaksIn(text: string, officeIds: readonly string[]): string[] {
  return [
    ...[...PRICE_PATTERNS, ...MARGIN_PATTERNS]
      .filter((pattern) => pattern.test(text))
      .map((pattern) => pattern.source),
    ...PRICED_OFFER_SCOPE.adjustments.filter((name) => text.includes(name)),
    ...officeIds.filter((id) => text.includes(id)),
  ];
}

/** A body the page received, or null when it could not be read. */
type Answer = { url: string; body: string | null };

/**
 * Every body the app and Supabase answered the page with, scripts and styles
 * aside. A body counts once its request finished: a stream that stays open,
 * such as a live count, never ends and is not read. The browser drops a body
 * when the page navigates, so the spec awaits the reads before each
 * navigation.
 */
function recordAnswers(page: Page): () => Promise<Answer[]> {
  const answers: Promise<Answer>[] = [];
  page.on('requestfinished', (request) => {
    if (/\/_next\/static\/|\.(?:css|js|woff2?|png|svg|ico)(?:\?|$)/.test(request.url())) return;
    answers.push(
      (async () => {
        const response = await request.response();
        try {
          return { url: request.url(), body: (await response?.text()) ?? '' };
        } catch {
          // A redirect has no body, and a navigation drops a background read's body.
          return { url: request.url(), body: null };
        }
      })(),
    );
  });
  return () => Promise.all(answers);
}

/** The tables and views of the public schema with their columns, as the generated types name them. */
function publicRelations(): Map<string, string[]> {
  const types = readFileSync(resolve(__dirname, '../../../lib/supabase/database.types.ts'), 'utf8');
  const start = types.indexOf('\n  public: {\n    Tables: {\n');
  const end = types.indexOf('\n    Functions: {\n', start);
  if (start < 0 || end < 0) throw new Error('The public schema was not found in the generated types.');
  const relations = new Map<string, string[]>();
  for (const [, name, row] of types
    .slice(start, end)
    .matchAll(/^ {6}([a-z0-9_]+): \{\n {8}Row: \{\n([\s\S]*?)\n {8}\};/gm)) {
    if (name && row)
      relations.set(
        name,
        [...row.matchAll(/^ {10}([a-z0-9_]+)\??: /gm)].flatMap(([, column]) => (column ? [column] : [])),
      );
  }
  return relations;
}

/** What the session's background read answers for a document: a signed URL to view it, or a refusal. */
function viewDocument(page: Page, organizationId: string, documentId: string): Promise<unknown> {
  return page.evaluate(
    async (input) => {
      const query = new URLSearchParams({ kind: 'document-view-url', input: JSON.stringify(input) });
      return (await fetch(`/api/background-read?${query}`, { cache: 'no-store' })).json();
    },
    { organizationId, documentId },
  );
}

/** The Data API as the page's signed-in session reaches it. */
function sessionClient(page: Page) {
  const context = page.context();
  const origin = new URL(page.url()).origin;
  return createServerClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    {
      global: { ...testSupabaseClientOptions.global },
      cookies: { getAll: () => context.cookies(origin), setAll: () => undefined },
    },
  );
}

test('as assigned employee and as project lead, no page, action, Data API read or document yields a price @AUDIT-SECURITY-OFFER-PRICES', async ({
  employeePage: page,
  bueroPage,
  world,
}) => {
  const answers = recordAnswers(page);
  const { job, project, offerIds, documentIds } =
    await test.step('the office converts two priced offers', async () => {
      const forJob = await seedPricedAcceptedOffer(world, 'Preisschutz Auftrag');
      const forProject = await seedPricedAcceptedOffer(world, 'Preisschutz Projekt');
      const converted = {
        job: await convertPricedOffer(world, forJob.offerId, 'job'),
        project: await convertPricedOffer(world, forProject.offerId, 'project'),
        offerIds: [forJob.offerId, forProject.offerId],
        documentIds: [forJob.documentId, forProject.documentId],
      };
      await seedJobAssignment({
        orgId: world.orgId,
        actorId: world.users.buero.id,
        jobId: converted.job.workId,
        userId: world.users.employee.id,
      });
      await seedProjectLead(world, converted.project.workId);
      return converted;
    });
  const officeIds = [...offerIds, ...documentIds];

  await test.step('the assigned employee reads the job scope as text, quantity and unit', async () => {
    await page.goto(`/auftraege/${encodeURIComponent(job.number)}`);
    const scope = workScope(page);
    for (const position of PRICED_OFFER_SCOPE.positions) await expectFieldScopePosition(scope, position);
    await expect(scope.getByText(PRICED_OFFER_SCOPE.text, { exact: true })).toBeVisible();
    for (const name of PRICED_OFFER_SCOPE.adjustments) await expect(textInDom(page, name)).toHaveCount(0);
    expect(leaksIn(await page.content(), officeIds)).toEqual([]);
  });

  await test.step('the project lead reads the project scope the same way', async () => {
    await answers();
    await page.goto(`/auftraege/projekt/${encodeURIComponent(project.number)}`);
    const scope = workScope(page);
    for (const position of PRICED_OFFER_SCOPE.positions) await expectFieldScopePosition(scope, position);
    for (const name of PRICED_OFFER_SCOPE.adjustments) await expect(textInDom(page, name)).toHaveCount(0);
    expect(leaksIn(await page.content(), officeIds)).toEqual([]);
  });

  await test.step("the offers' PDFs open for the office and not for the employee", async () => {
    await bueroPage.goto('/dashboard');
    for (const documentId of documentIds) {
      expect(await viewDocument(bueroPage, world.orgId, documentId)).toMatchObject({ success: true });
      expect(await viewDocument(page, world.orgId, documentId)).toEqual({
        success: false,
        error: 'not_authorized',
      });
    }
  });

  await test.step('the offers stay with the office, and search finds the job without them', async () => {
    for (const offerId of offerIds) {
      await answers();
      await page.goto(`/angebote/${offerId}`);
      await expect(page).toHaveURL(/\/dashboard$/);
    }
    await answers();
    await page.goto('/angebote');
    await expect(page).toHaveURL(/\/dashboard$/);
    const search = await searchEverywhere(page, `Heizraum Ahornweg ${world.runId}`);
    await expect(searchHit(search, 'auftraege', `Heizraum Ahornweg ${world.runId} job`)).toBeVisible();
    expect(leaksIn(await page.content(), officeIds)).toEqual([]);
  });

  await test.step('no table, view or order function of the Data API answers a price', async () => {
    const client = sessionClient(page);
    // The client reads as the employee, through the page's own cookies.
    expect((await client.auth.getUser()).data.user?.id).toBe(world.users.employee.id);
    const relations = publicRelations();
    expect([...relations.keys()]).toEqual(
      expect.arrayContaining(['orders', 'order_lines', 'offers', 'documents']),
    );
    const leaks: string[] = [];
    for (const [relation, columns] of relations) {
      const whole = await client.from(relation).select('*').limit(1000);
      // A relation with column grants refuses `*`: each column it grants is read on its own.
      const reads = whole.error
        ? await Promise.all(columns.map((column) => client.from(relation).select(column).limit(1000)))
        : [whole];
      for (const { data, error } of reads) {
        if (error) {
          expect(error.code, `${relation}: ${error.message}`).toBe('42501');
          continue;
        }
        // A full page could hide a further row; no relation of this world holds that many for the field.
        expect(data.length, `${relation} answered a full page`).toBeLessThan(1000);
        leaks.push(...leaksIn(JSON.stringify(data), officeIds).map((leak) => `${relation}: ${leak}`));
      }
    }
    expect(leaks).toEqual([]);
    const reads = [
      client.rpc('get_work_orders', { p_organization_id: world.orgId, p_kind: 'job', p_work_id: job.workId }),
      client.rpc('get_work_scope', { p_organization_id: world.orgId, p_kind: 'job', p_work_id: job.workId }),
      ...offerIds.map((offerId) =>
        client.rpc('get_offer_order', { p_organization_id: world.orgId, p_offer_id: offerId }),
      ),
    ];
    for (const { data, error } of await Promise.all(reads)) {
      expect(data).toBeNull();
      expect(error?.code).toBe('42501');
    }
  });

  await test.step('nothing the pages and their actions answered holds a price or the offer', async () => {
    // The detector itself finds a margin sent without being rendered, plain and as an inline payload.
    for (const payload of [
      '{"marginPermille":478}',
      'self.__next_f.push([1,"{\\"marginPermille\\":478}"])',
    ]) {
      expect(leaksIn(payload, [])).not.toEqual([]);
    }
    const read = await answers();
    expect(
      read.flatMap((answer) =>
        // A page the spec opened by an offer's id echoes that id from its own address.
        answer.body
          ? leaksIn(
              answer.body,
              officeIds.filter((id) => !answer.url.includes(id)),
            ).map((leak) => `${answer.url}: ${leak}`)
          : [],
      ),
    ).toEqual([]);
    // The bodies were read: the work pages with the work's title, and the search's background read with the job.
    const inspected = [
      { label: 'job page', text: job.title, path: `/auftraege/${job.number}`, kind: null },
      {
        label: 'project page',
        text: project.title,
        path: `/auftraege/projekt/${project.number}`,
        kind: null,
      },
      { label: 'search', text: job.title, path: '/api/background-read', kind: 'global-search' },
    ].map(({ label, text, path, kind }) => ({
      label,
      read: read.some(({ url, body }) => {
        const answered = new URL(url);
        return (
          answered.pathname === path && answered.searchParams.get('kind') === kind && !!body?.includes(text)
        );
      }),
    }));
    expect(inspected).toEqual(inspected.map(({ label }) => ({ label, read: true })));
  });
});
