import { expect, test } from './support/fixtures';
import {
  renameOfferCustomer,
  seedInstallationOfferDraft,
  seedOfferCustomer,
  seedOfferSender,
} from './support/db/offer-journeys';
import {
  acceptanceHeadline,
  acceptedScopeLine,
  acceptOfferButton,
  chosenOptionMark,
  addOfferPosition,
  addOfferTitel,
  changeOfferQuantity,
  createOfferInDialog,
  offerDecision,
  offerEditor,
  offerHeaderCustomer,
  offerRevision,
  recordOfferAcceptance,
  recordOfferSent,
  revisionRecipient,
  revisionReplacedMark,
  saveOfferContent,
  startOfferRevision,
} from './support/steps/angebote';
import { expectGone } from './support/steps/shared';
import { switchScheme } from '../../lib/testing/scheme';

// E2a — The estimator's offers (@E2A-K9B, werk-flow/werkflow-planning#625):
// the office writes a service offer and records it as sent and accepted, and
// sends an installation offer with several Titel, a Bedarfs- and an
// Alternativposition and a Nachlass, revises it, records the Annahme of the
// revision with the chosen options, and the accepted revision and its
// Auftragsumfang stay as they were. The rules sit below the browser:
// supabase/tests/offer_sending.sql and offer_acceptance.sql,
// lib/offers/*-boundaries.test.ts, lib/offers/amounts.test.ts and
// tests/ui-contracts/offers.spec.ts. golden:e2a-conversion converts accepted
// offers into work.

test.describe('E2a Angebote schreiben, überarbeiten und annehmen @E2A-K9B', () => {
  test('E2-F01 Büro schreibt ein Wartungsangebot, hält es als gesendet fest und erfasst die Annahme', async ({
    bueroPage,
    world,
  }) => {
    await seedOfferSender(world);
    await seedOfferCustomer(world, 'Hausverwaltung Ebereschenhof');
    const title = `Wartung Gastherme Ebereschenhof ${world.runId}`;

    await test.step('Büro legt das Wartungsangebot an', async () => {
      await bueroPage.goto('/angebote');
      await createOfferInDialog(bueroPage, title, `Hausverwaltung Ebereschenhof ${world.runId}`);
    });

    await test.step('Büro schreibt den Titel mit zwei Positionen und speichert', async () => {
      await addOfferTitel(bueroPage, 1, 'Wartung Ebereschenhof');
      // 1,5 Std at 74,40 € is 111,60 €; one Wartungsset at 38,90 €: 150,50 € net, 28,60 € VAT.
      await addOfferPosition(bueroPage, 1, '1.1', {
        name: 'Wartung Gastherme Eberesche',
        quantity: '1,5',
        unit: 'Stunde',
        price: '74,40',
      });
      await addOfferPosition(bueroPage, 1, '1.2', {
        name: 'Wartungsset Eberesche',
        quantity: '1',
        unit: 'Stück',
        price: '38,90',
      });
      await saveOfferContent(bueroPage);
      await expect(offerEditor(bueroPage)).toContainText('179,10 €');
    });

    await test.step('Büro prüft die Vorschau und hält Revision 1 als gesendet fest', async () => {
      await recordOfferSent(bueroPage, 1, 'Heruntergeladen');
      await expect(offerRevision(bueroPage, 1)).toContainText('179,10 €');
      await expect(offerEditor(bueroPage)).toHaveCount(0);
    });

    await test.step('Büro erfasst die Annahme, der Auftragsumfang ist die gesendete Revision', async () => {
      await recordOfferAcceptance(bueroPage, {
        revision: 1,
        acceptedBy: 'Erika Musterfrau',
        channel: 'Telefon',
        options: [],
        totals: '150,50 € netto, 179,10 € brutto',
      });
      const decision = offerDecision(bueroPage);
      await expect(acceptanceHeadline(decision, 1, 'Erika Musterfrau')).toBeVisible();
      await expect(acceptedScopeLine(decision, '1.1 Wartung Gastherme Eberesche')).toContainText('111,60 €');
      await expect(acceptedScopeLine(decision, '1.2 Wartungsset Eberesche')).toContainText('38,90 €');
    });
  });

  test('E2-F02 Admin überarbeitet ein Installationsangebot mit mehreren Titeln und erfasst die Annahme mit Bedarfs- und Alternativposition', async ({
    adminPage,
    world,
  }) => {
    // The service offer runs in the light scheme, this journey in the dark one.
    await switchScheme(adminPage, 'dark');
    await seedOfferSender(world);
    const clientId = await seedOfferCustomer(world, 'Hausverwaltung Birkenhof');
    const offerId = await seedInstallationOfferDraft(world, 'Heizungstausch Birkenhof', clientId);

    await test.step('Admin hält Revision 1 mit drei Titeln und dem Nachlass als gesendet fest', async () => {
      await adminPage.goto(`/angebote/${offerId}`);
      await expect(offerEditor(adminPage)).toContainText('9.188,00 €');
      await recordOfferSent(adminPage, 1, 'Post');
      // 9.188,00 € net and 19 %.
      await expect(offerRevision(adminPage, 1)).toContainText('10.933,72 €');
    });

    await test.step('Admin überarbeitet die Rohrlänge und hält Revision 2 fest', async () => {
      await startOfferRevision(adminPage, 2);
      // 30 m at 32,00 € is 960,00 €: Titel 2 sums 2.160,00 € less 5 %, 108,00 €.
      await changeOfferQuantity(adminPage, '2.2', '30');
      await saveOfferContent(adminPage);
      await recordOfferSent(adminPage, 2, 'Post');
      // 9.340,00 € net and 19 %.
      await expect(offerRevision(adminPage, 2)).toContainText('11.114,60 €');
      await expect(revisionReplacedMark(offerRevision(adminPage, 1), 2)).toBeVisible();
      await expect(offerRevision(adminPage, 1)).toContainText('10.933,72 €');
    });

    await test.step('Admin erfasst die Annahme mit der Neutralisationsbox und der kleineren Therme', async () => {
      // 1.2 240,00 € and 1.3 5.800,00 € in place of 1.1, 2.052,00 € and 1.088,00 €: 9.180,00 € net.
      await recordOfferAcceptance(adminPage, {
        revision: 2,
        acceptedBy: 'Max Mustermann',
        channel: 'Unterschriebenes Angebot',
        options: ['1.2', '1.3'],
        totals: '9.180,00 € netto, 10.924,20 € brutto',
      });
    });

    await test.step('Die angenommene Revision und ihr Auftragsumfang bleiben, wie sie waren', async () => {
      await renameOfferCustomer(world, clientId, 'Wohnungsbau Birkenhof');
      await adminPage.reload();
      // The header follows the customer; the Annahme and the sent revision keep what they froze.
      await expect(offerHeaderCustomer(adminPage, `Wohnungsbau Birkenhof ${world.runId}`)).toBeVisible();
      const decision = offerDecision(adminPage);
      await expect(acceptanceHeadline(decision, 2, 'Max Mustermann')).toBeVisible();
      const box = acceptedScopeLine(decision, '1.2 Neutralisationsbox Birke');
      await expect(chosenOptionMark(box, 'bedarf')).toBeVisible();
      const smaller = acceptedScopeLine(decision, '1.3 Gas-Brennwerttherme Birke 20 kW');
      await expect(chosenOptionMark(smaller, { replaces: '1.1' })).toBeVisible();
      await expectGone(acceptedScopeLine(decision, '1.1 Gas-Brennwerttherme Birke 24 kW'));
      await expect(acceptedScopeLine(decision, '2.3 Nachlass Hydraulik')).toContainText('-108,00 €');
      await expect(decision).toContainText('10.924,20 €');
      const recipient = `Hausverwaltung Birkenhof ${world.runId}`;
      await expect(revisionRecipient(offerRevision(adminPage, 2), recipient)).toBeVisible();
      await expect(acceptOfferButton(adminPage)).toHaveCount(0);
      await expect(offerEditor(adminPage)).toHaveCount(0);
    });
  });
});
