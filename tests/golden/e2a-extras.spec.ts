import { expect, test } from './support/fixtures';
import { readOfferWork, seedConvertedOffer } from './support/db/offer-conversions';
import {
  EXTRA_OFFER_SHOWN,
  EXTRA_RATES,
  EXTRA_TIME_AND_MATERIAL_WORK,
  priceExtraOffer,
  readExtraOffer,
  readJobExtras,
  seedExtraRates,
  seedJobLead,
  sendExtraOffer,
  submitChangeNachweis,
} from './support/db/order-extras';
import {
  approveWorkArtifact,
  beginWorkArtifact,
  closeWorkArtifactDialog,
  fillWorkArtifactAuthorizationFacts,
  selectWorkArtifactAuthorization,
  selectWorkArtifactPriceBasis,
  submitWorkArtifactAndClose,
  workArtifactDialog,
  workArtifactEntry,
  workArtifactField,
} from './support/spec-helpers/work-artifact-dialog';
import { openRolePage } from './support/streamed-content';
import { settled } from './support/steps/interaction';
import { offerEditor, recordOfferAcceptance } from './support/steps/angebote';
import { workScope } from './support/steps/offer-conversion';
import {
  createExtraOfferFromCard,
  extraCard,
  EXTRA_LABELS,
  FIELD_TIME_AND_MATERIAL_CHANGE,
  officeChangeHeading,
  takeExtraStep,
} from './support/steps/order-extras';
import { confirmed, expectGone, sectionErrors, textInDom, visibleText } from './support/steps/shared';
import { fieldPackTab } from './support/steps/work-field-pack';

// E2a — Nachträge (@E2A-K15, werk-flow/werkflow-planning#755): on a job with an
// order, the employee records a Regie- oder Änderungsnachweis with the
// customer's answer, its Projektleitung approves it, and the office agrees it
// „nach Aufwand“, prices a second as a Nachtragsangebot, releases both and
// disputes a third. The office reads the frozen rates and the priced change on
// the order; the field and the lead read both released changes as text, never a
// price or an amount. The rules sit below the browser: supabase/tests/order_extras.sql,
// order_changes.sql and order_extra_rates.sql, lib/orders/extra-boundaries.test.ts
// and the scope projection's boundary in lib/orders/boundaries.test.ts.

const OFFERED = 'Zusätzlicher Heizkörper Bad';
const DISPUTED = 'Handtuchheizkörper Gäste-WC';
const DONE = EXTRA_TIME_AND_MATERIAL_WORK;
/** Every price of the journey: the frozen rates and the Nachtragsangebot's amounts. */
const PRICES = [...EXTRA_RATES.map((rate) => rate.shown.replace(' €', '')), ...EXTRA_OFFER_SHOWN.amounts];

test.describe('E2a Nachträge @E2A-K15', () => {
  test('ein Nachtrag wird gemeldet und bestätigt, das Büro vereinbart ihn nach Aufwand, einen zweiten per Nachtragsangebot und markiert einen dritten als strittig; Monteur und Projektleitung sehen keinen Preis', async ({
    browser,
    bueroPage,
    employeePage,
    world,
    businessDate,
  }) => {
    const byEffort = `Absperrung Heizkreis 2 ${world.runId}`;
    await seedExtraRates(world);
    const job = await readOfferWork(world, await seedConvertedOffer(world, 'Bad Ebereschenweg'));
    if (!job) throw new Error('The converted offer has no job.');
    const jobRoute = `/auftraege/${encodeURIComponent(job.number)}`;
    const lead = await seedJobLead(world, job.workId);
    await submitChangeNachweis(world, job.workId, OFFERED);
    await submitChangeNachweis(world, job.workId, DISPUTED);
    const { context: leadContext, page: leadPage } = await openRolePage({
      browser,
      world,
      role: 'employee',
      account: { user: lead, organizationId: world.orgId },
    });
    try {
      await test.step('Der Monteur erfasst den Nachweis mit der Zusage der Kundin, nach Aufwand', async () => {
        await employeePage.goto(jobRoute);
        await workArtifactEntry(employeePage, OFFERED).click();
        const submitted = workArtifactDialog(employeePage);
        await expect(visibleText(submitted, EXTRA_LABELS.onRecord, true)).toBeVisible();
        await closeWorkArtifactDialog(submitted);
        await expect(submitted).toBeHidden();
        const dialog = await beginWorkArtifact(employeePage, {
          kind: 'change_work',
          title: byEffort,
          summary: 'Zusätzliche Absperrung am Heizkreis 2',
          customerFacing: true,
        });
        await workArtifactField(dialog, 'changeWork').fill(DONE);
        await workArtifactField(dialog, 'reason').fill('Leitung lag anders als im Plan.');
        await workArtifactField(dialog, 'requestedBy').fill('Erika Musterfrau, Eigentümerin');
        await selectWorkArtifactAuthorization(employeePage, dialog, 'authorized');
        await fillWorkArtifactAuthorizationFacts(employeePage, dialog, {
          by: 'Erika Musterfrau',
          channel: 'verbal',
          on: businessDate,
        });
        await selectWorkArtifactPriceBasis(employeePage, dialog, 'time_and_material');
        await submitWorkArtifactAndClose(dialog);
        expect(await readJobExtras(world, job.workId)).toContainEqual(
          expect.objectContaining({ title: byEffort, leadState: 'reported', priceStatus: 'unpriced' }),
        );
      });

      await test.step('Die Projektleitung bestätigt ihn', async () => {
        await leadPage.goto(jobRoute);
        await approveWorkArtifact(leadPage, byEffort);
        expect(await readJobExtras(world, job.workId)).toContainEqual(
          expect.objectContaining({ title: byEffort, leadState: 'confirmed' }),
        );
      });

      await test.step('Das Büro vereinbart ihn nach Aufwand und gibt ihn frei', async () => {
        await bueroPage.goto(jobRoute);
        await takeExtraStep(bueroPage, byEffort, 'time_and_material');
        await takeExtraStep(bueroPage, byEffort, 'released');
        const scope = confirmed(workScope(bueroPage));
        await expect(scope).toContainText(officeChangeHeading(byEffort));
        for (const rate of EXTRA_RATES) await expect(scope).toContainText(rate.name);
        for (const rate of EXTRA_RATES) await expect(scope).toContainText(rate.shown);
        expect(await readJobExtras(world, job.workId)).toContainEqual(
          expect.objectContaining({
            title: byEffort,
            decision: 'released',
            priceStatus: 'agreed',
            amountCents: null,
            frozenRates: 1,
          }),
        );
      });

      await test.step('Das Büro bepreist den zweiten per Nachtragsangebot und gibt ihn frei', async () => {
        await createExtraOfferFromCard(bueroPage, OFFERED);
        const { offerId } = await readExtraOffer(world, job.workId, OFFERED);
        await priceExtraOffer(world, offerId);
        await bueroPage.reload();
        const main = bueroPage.getByRole('main');
        await expect(
          main.getByRole('heading', { name: officeChangeHeading(OFFERED), exact: true }),
        ).toBeVisible();
        const editor = offerEditor(bueroPage);
        await expect(editor).toBeVisible();
        await settled(editor);
        await expect(sectionErrors(main)).toHaveCount(0);
        await sendExtraOffer(world, offerId);
        await bueroPage.reload();
        await recordOfferAcceptance(bueroPage, {
          revision: 1,
          acceptedBy: 'Erika Musterfrau',
          channel: 'Telefon',
          options: [],
          totals: EXTRA_OFFER_SHOWN.totals,
        });
        await bueroPage.goto(jobRoute);
        await takeExtraStep(bueroPage, OFFERED, 'released');
        await expect(confirmed(workScope(bueroPage))).toContainText(EXTRA_OFFER_SHOWN.positionPrice);
        await expect(
          visibleText(confirmed(workScope(bueroPage)), EXTRA_LABELS.releasedTotal, true),
        ).toBeVisible();
        expect(await readJobExtras(world, job.workId)).toContainEqual(
          expect.objectContaining({
            title: OFFERED,
            decision: 'released',
            amountCents: 53_351,
            frozenRates: 0,
          }),
        );
      });

      await test.step('Das Büro markiert den dritten als strittig', async () => {
        await takeExtraStep(bueroPage, DISPUTED, 'disputed', 'Die Kundin bestreitet den Auftrag.');
        expect(await readJobExtras(world, job.workId)).toContainEqual(
          expect.objectContaining({ title: DISPUTED, decision: 'open', priceStatus: 'disputed' }),
        );
      });

      for (const [who, page] of [
        ['Der Monteur', employeePage],
        ['Die Projektleitung', leadPage],
      ] as const) {
        await test.step(`${who} sieht beide freigegebenen Nachträge als Text, keinen Preis und keinen Betrag`, async () => {
          await page.goto(jobRoute);
          await fieldPackTab(page.getByRole('main'), 'order').click();
          const scope = confirmed(workScope(page));
          await expect(scope).toContainText(FIELD_TIME_AND_MATERIAL_CHANGE);
          await expect(scope).toContainText(DONE);
          await expect(scope).toContainText(EXTRA_OFFER_SHOWN.position);
          for (const price of PRICES) await expectGone(textInDom(page, price));
          // The office's Nachträge, with their prices, are no section of theirs.
          await expectGone(extraCard(page, byEffort));
        });
      }
    } finally {
      await leadContext.close();
    }
  });
});
