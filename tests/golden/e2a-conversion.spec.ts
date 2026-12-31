import { expect, test } from './support/fixtures';
import {
  PRICED_OFFER_SCOPE,
  readOfferWork,
  renumberJob,
  seedPricedAcceptedOffer,
} from './support/db/offer-conversions';
import { seedJobAssignment } from './support/db/work';
import {
  convertOfferInDialog,
  expectFieldScopePosition,
  offerWorkLink,
  scopeLine,
  workScope,
} from './support/steps/offer-conversion';
import { hydratedAndSettled } from './support/steps/interaction';
import { textInDom } from './support/steps/shared';
import { fieldPackTab } from './support/steps/work-field-pack';

// E2a — An accepted offer becomes work (@E2A-K12, werk-flow/werkflow-planning#632):
// the office converts an accepted offer once, into a job and another into a
// project, and reads the Auftragsumfang with its prices on the work; the
// assigned field worker reads the same scope as text, quantity and unit. An
// open offer page follows its job when another session renumbers it. The
// conversion's rules sit below the browser: supabase/tests/offer_conversion.sql,
// lib/orders/boundaries.test.ts, tests/ui-contracts/offers.spec.ts and
// offer-work-link.spec.ts; the field's price boundary is the
// audit:security:offer-prices journey.

test.describe('E2a Angebot in Arbeit übernehmen @E2A-K12', () => {
  test('Büro übernimmt ein angenommenes Angebot als Auftrag, der Monteur sieht den Umfang ohne Preise', async ({
    bueroPage,
    employeePage,
    world,
  }) => {
    const { offerId } = await seedPricedAcceptedOffer(world, 'Kesseltausch Ahornweg');
    const title = `Kesseltausch Ahornweg ${world.runId} Auftrag`;

    const job = await test.step('Büro übernimmt das Angebot als neuen Auftrag', async () => {
      await bueroPage.goto(`/angebote/${offerId}`);
      await convertOfferInDialog(bueroPage, 'job', title);
      const work = await readOfferWork(world, offerId);
      expect(work).toMatchObject({ kind: 'job' });
      if (!work) throw new Error('The converted offer has no work.');
      await expect(offerWorkLink(bueroPage, work.number)).toBeVisible();
      return work;
    });

    await test.step('Der Auftrag zeigt dem Büro den Auftragsumfang mit Preisen', async () => {
      await offerWorkLink(bueroPage, job.number).click();
      await expect(bueroPage).toHaveURL(new RegExp(`/auftraege/${job.number}$`));
      const scope = workScope(bueroPage);
      const [boiler] = PRICED_OFFER_SCOPE.positions;
      await expect(scopeLine(scope, `${boiler.number} ${boiler.name}`)).toContainText('7.314,57 €');
      await expect(scopeLine(scope, PRICED_OFFER_SCOPE.adjustments[0])).toContainText('379,13 €');
    });

    await test.step('Der zugewiesene Monteur sieht Text, Menge und Einheit, keinen Preis', async () => {
      await seedJobAssignment({
        orgId: world.orgId,
        actorId: world.users.buero.id,
        jobId: job.workId,
        userId: world.users.employee.id,
      });
      await employeePage.goto(`/auftraege/${job.number}`);
      await fieldPackTab(employeePage.getByRole('main'), 'order').click();
      const scope = workScope(employeePage);
      for (const position of PRICED_OFFER_SCOPE.positions) await expectFieldScopePosition(scope, position);
      await expect(textInDom(employeePage, '7.314,57')).toHaveCount(0);
      await expect(textInDom(employeePage, PRICED_OFFER_SCOPE.adjustments[0])).toHaveCount(0);
    });

    await test.step('Das offene Angebot folgt dem Auftrag, wenn er eine neue Nummer bekommt', async () => {
      await bueroPage.goto(`/angebote/${offerId}`);
      await expect(offerWorkLink(bueroPage, job.number)).toBeVisible();
      // The catch-up read Realtime's join starts settles first, so only the renumber's event can move the link.
      await hydratedAndSettled(bueroPage);
      const renumbered = `${job.number}-A`;
      await renumberJob(world, job.workId, renumbered);
      await expect(offerWorkLink(bueroPage, renumbered)).toHaveAttribute('href', `/auftraege/${renumbered}`);
    });
  });

  test('Admin übernimmt ein angenommenes Angebot als Projekt mit seinem Auftragsumfang', async ({
    adminPage,
    world,
  }) => {
    const { offerId } = await seedPricedAcceptedOffer(world, 'Heizungssanierung Ahornweg');

    const project = await test.step('Admin übernimmt das Angebot als neues Projekt', async () => {
      await adminPage.goto(`/angebote/${offerId}`);
      await convertOfferInDialog(adminPage, 'project', `Heizungssanierung Ahornweg ${world.runId} Projekt`);
      const work = await readOfferWork(world, offerId);
      expect(work).toMatchObject({ kind: 'project' });
      if (!work) throw new Error('The converted offer has no work.');
      return work;
    });

    await test.step('Das Projekt zeigt den Auftragsumfang mit Preisen', async () => {
      await offerWorkLink(adminPage, project.number).click();
      await expect(adminPage).toHaveURL(new RegExp(`/auftraege/projekt/${project.number}$`));
      const scope = workScope(adminPage);
      const [, pipe] = PRICED_OFFER_SCOPE.positions;
      await expect(scopeLine(scope, `${pipe.number} ${pipe.name}`)).toContainText('4.419,84 €');
      await expect(scope).toContainText('17.145,18 €');
    });
  });
});
