import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServerClient } from '@supabase/ssr';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { testSupabaseClientOptions } from '../../golden/support/client-options';
import {
  convertPricedOffer,
  PRICED_OFFER_CENTS,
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
// Below the browser: lib/orders/field-scope.test.ts (the priceless type),
// supabase/tests/offer_conversion.sql (grants and values per column) and
// lib/testing/fixtures/offer-sending-boundaries.ts (no signed URL of the
// offer's PDF for an employee).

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

/** Each price of the offer, or the name of its Nachlass or Zuschlag, that `text` holds. */
function pricesIn(text: string): string[] {
  return [
    ...PRICE_PATTERNS.filter((pattern) => pattern.test(text)).map((pattern) => pattern.source),
    ...PRICED_OFFER_SCOPE.adjustments.filter((name) => text.includes(name)),
  ];
}

/** A body the page received: the prices it holds, or null when it could not be read. */
type Answer = { url: string; prices: string[] | null };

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
          return { url: request.url(), prices: pricesIn((await response?.text()) ?? '') };
        } catch {
          // A redirect has no body, and a navigation drops a background read's body.
          return { url: request.url(), prices: null };
        }
      })(),
    );
  });
  return () => Promise.all(answers);
}

/** The tables and views of the public schema, as the generated types name them. */
function publicRelations(): string[] {
  const types = readFileSync(resolve(__dirname, '../../../lib/supabase/database.types.ts'), 'utf8');
  const start = types.indexOf('\n  public: {\n    Tables: {\n');
  const end = types.indexOf('\n    Functions: {\n', start);
  if (start < 0 || end < 0) throw new Error('The public schema was not found in the generated types.');
  return [...types.slice(start, end).matchAll(/^ {6}([a-z0-9_]+): \{$/gm)].flatMap(([, name]) =>
    name ? [name] : [],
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

  await test.step('the assigned employee reads the job scope as text, quantity and unit', async () => {
    await page.goto(`/auftraege/${encodeURIComponent(job.number)}`);
    const scope = workScope(page);
    for (const position of PRICED_OFFER_SCOPE.positions) await expectFieldScopePosition(scope, position);
    await expect(scope.getByText(PRICED_OFFER_SCOPE.text, { exact: true })).toBeVisible();
    for (const name of PRICED_OFFER_SCOPE.adjustments) await expect(textInDom(page, name)).toHaveCount(0);
  });

  await test.step('the project lead reads the project scope the same way', async () => {
    await answers();
    await page.goto(`/auftraege/projekt/${encodeURIComponent(project.number)}`);
    const scope = workScope(page);
    for (const position of PRICED_OFFER_SCOPE.positions) await expectFieldScopePosition(scope, position);
    for (const name of PRICED_OFFER_SCOPE.adjustments) await expect(textInDom(page, name)).toHaveCount(0);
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
  });

  await test.step('no table, view or order function of the Data API answers a price', async () => {
    const client = sessionClient(page);
    const relations = publicRelations();
    expect(relations).toEqual(expect.arrayContaining(['orders', 'order_lines', 'offers', 'documents']));
    const leaks: string[] = [];
    for (const relation of relations) {
      const { data, error } = await client.from(relation).select('*').limit(1000);
      if (error) continue;
      // A full page could hide a further row; no relation of this world holds that many for the field.
      expect(data.length, `${relation} answered a full page`).toBeLessThan(1000);
      const text = JSON.stringify(data);
      leaks.push(...pricesIn(text).map((price) => `${relation}: ${price}`));
      leaks.push(
        ...[...offerIds, ...documentIds].filter((id) => text.includes(id)).map((id) => `${relation}: ${id}`),
      );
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
    const read = await answers();
    expect(read.filter((answer) => answer.prices && answer.prices.length > 0)).toEqual([]);
    // The pages the field reads the work on were read; a background read the next navigation dropped is not.
    for (const path of [`/auftraege/${job.number}`, `/auftraege/projekt/${project.number}`]) {
      expect(read.filter((answer) => new URL(answer.url).pathname === path && answer.prices)).not.toEqual([]);
    }
  });
});
