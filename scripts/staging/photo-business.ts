import { randomBytes } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

import { PHOTO_TOPIC_LABELS } from '../../lib/photo-cases/customer-form';
import { PHOTO_MOTIFS } from '../../lib/photo-cases/customer-motifs';
import { PHOTO_CASE_STAGE_LABELS } from '../../lib/photo-cases/stages';
import { STAGING_ORIGIN } from '../../lib/testing/staging/boundary';
import {
  OWNER_BUSINESS,
  OWNER_CASES,
  ownerCaseCounts,
  type PhotographedCase,
} from '../../lib/testing/staging/owner-test';
import {
  MEMBER_ROLES,
  namedStep,
  newRunId,
  runOrganizationName,
  type MemberRole,
} from '../../lib/testing/staging/runs';
import {
  askCustomer,
  createPhotoLink,
  openPhotoCase,
  photoCaseStage,
} from '../../tests/golden/support/steps/automations';
import {
  customerStep,
  customerWords,
  fillCustomerContact,
  openCustomerContact,
  openCustomerPhotos,
  sendCustomerEntry,
} from '../../tests/golden/support/steps/customer-photos';
import {
  addCustomerButton,
  customerCreateDialog,
  customerCreateSubmit,
  customerFormField,
} from '../../tests/golden/support/steps/customers';
import { hydrated, hydratedAndSettled } from '../../tests/golden/support/steps/interaction';
import {
  cleanUpActors,
  createActor,
  createPhotoAdmin,
  failureLine,
  keepForOwner,
  loadKit,
  signIn,
  withStagingBrowser,
  writePrivate,
  type Actor,
  type RunOrganization,
} from './kit';
import { inviteMembers, joinOrganization } from './members';
import { onboardAdmin } from './onboarding';
import {
  choosePicture,
  drawPicture,
  issuedLink,
  onboardReleasedAdmin,
  openAutomations,
  PICTURES,
} from './photo-steps';

// `bun run staging:photo-business` (.claude/skills/staging-journey/SKILL.md): an invented business with a
// case in every stage, for the owner's own test of the photo link. A complete one stays on staging until
// `staging:cleanup -- --run <run id>` names each of its runs. An incomplete one is cleaned up at once.

const kit = loadKit();
const network = { timeout: 30_000 };
/** Every actor of this setup, each of its own run. The Admin comes before its members, as their cleanup needs. */
const actors: Actor[] = [];

/**
 * Creates an actor in a run of its own. It joins `actors` only once its creation succeeded, so a failed
 * setup never touches an actor it did not make. One whose answer got lost carries no mark yet, and the
 * sweep of old runs removes it.
 */
async function newActor(create: (runId: string) => Promise<Actor>): Promise<Actor> {
  const actor = await create(newRunId(new Date(), randomBytes(3).toString('hex')));
  actors.push(actor);
  kit.log('actor created', { run: actor.runId, actor: actor.id });
  return actor;
}

/** The office's list, loaded anew. */
async function openList(office: Page): Promise<void> {
  await office.goto('/automationen');
  await hydratedAndSettled(office);
}

/** Saves what the customer reads about the business, and one customer without a case. */
async function furnish(office: Page): Promise<void> {
  await office.goto('/einstellungen/dokumente');
  await hydratedAndSettled(office);
  for (const [label, value] of Object.entries(OWNER_BUSINESS.profile))
    await office.getByRole('textbox', { name: label, exact: true }).fill(value);
  await office.getByRole('button', { name: 'Angaben speichern', exact: true }).click();
  await expect(office.getByText('Die Firmenangaben wurden gespeichert.')).toBeVisible(network);
  await office.goto('/kunden');
  await hydratedAndSettled(office);
  await addCustomerButton(office).click();
  const form = customerCreateDialog(office);
  await customerFormField(form, 'name').fill(OWNER_BUSINESS.customer);
  await customerCreateSubmit(office).click();
  await expect(form).toBeHidden(network);
}

/** Runs one customer's part on a phone of their own. */
async function onPhone(org: RunOrganization, act: (phone: Page) => Promise<void>): Promise<void> {
  await withStagingBrowser(
    kit,
    async (phone) => {
      await phone.setViewportSize({ width: 375, height: 800 });
      await act(phone);
    },
    org,
  );
}

async function openOnly(phone: Page, link: string): Promise<void> {
  await phone.goto(link);
  await expect(phone.getByRole('button', { name: 'Los geht’s', exact: true })).toBeVisible(network);
}

/** Hands over the case's photos and, with words, sends the entry. */
async function photograph(phone: Page, link: string, prepared: PhotographedCase): Promise<void> {
  const { topic, pictures, unchecked, words } = prepared;
  if (unchecked) await phone.route('**/api/fotos/foto-pruefen', (route) => route.abort());
  await openCustomerPhotos(phone, link, PHOTO_TOPIC_LABELS[topic]);
  const motifs = PHOTO_MOTIFS[topic];
  // The check may want a drawn picture again: either answer is one.
  const answer = unchecked ? /^Dieses Foto ist da\.$/ : /gut zu erkennen\.$|Geht es noch einmal/;
  for (const [index, motif] of motifs.entries()) {
    await expect(customerStep(phone, `Foto ${index + 1} von ${motifs.length}: ${motif.title}`)).toBeVisible();
    const picture = pictures[index];
    if (picture) {
      await choosePicture(phone, picture);
      await expect(phone.getByRole('status').filter({ hasText: answer })).toBeVisible(network);
    }
    if (!words) return;
    await phone.getByRole('button', { name: picture ? 'Weiter' : 'Ohne Foto weiter', exact: true }).click();
  }
  await customerWords(phone).fill(words ?? '');
  await openCustomerContact(phone);
  await fillCustomerContact(phone, {
    street: 'Wolkenkesselweg 7',
    postalCode: '00042',
    city: 'Fantasiedorf',
    phone: prepared.phone,
  });
  await sendCustomerEntry(phone);
  await expect(customerStep(phone, 'Alles ist angekommen')).toBeVisible(network);
}

/** Asks for one more photo, which the customer adds and does not send. */
async function askAgain(office: Page, org: RunOrganization, name: string, wanted: string): Promise<void> {
  await openList(office);
  await photoCaseStage(office, PHOTO_CASE_STAGE_LABELS.bereit).click();
  await openPhotoCase(office, name);
  await askCustomer(office, name, wanted);
  const link = await issuedLink(kit, office, name);
  await onPhone(org, async (phone) => {
    await phone.goto(link);
    await hydrated(phone);
    await expect(customerStep(phone, 'Es fehlt noch etwas')).toBeVisible(network);
    await choosePicture(phone, 'tropfen');
    await expect(phone.getByText('Foto 1 ist da.')).toBeVisible(network);
  });
}

/** Prepares every case, checks the chart and answers the links no customer opened, by customer. */
async function prepareCases(
  office: Page,
  org: RunOrganization,
  admin: Actor,
): Promise<Record<string, string>> {
  await openAutomations(office, admin);
  await namedStep('business details', () => furnish(office));
  const unopened: Record<string, string> = {};
  for (const prepared of OWNER_CASES)
    await namedStep(`case ${prepared.stage}`, async () => {
      await openList(office);
      await createPhotoLink(office, prepared.name, prepared.phone);
      const link = await issuedLink(kit, office, prepared.name);
      if (prepared.stage === 'gesendet') unopened[prepared.name] = link;
      else if (prepared.stage === 'geoeffnet') await onPhone(org, (phone) => openOnly(phone, link));
      else {
        await onPhone(org, (phone) => photograph(phone, link, prepared));
        if (prepared.wanted) await askAgain(office, org, prepared.name, prepared.wanted);
      }
      kit.log('case prepared', { stage: prepared.stage });
    });
  await openList(office);
  for (const { stage, count } of ownerCaseCounts())
    await namedStep(`chart ${stage}`, () =>
      expect(photoCaseStage(office, PHOTO_CASE_STAGE_LABELS[stage], count)).toBeVisible(network),
    );
  kit.log('chart shows every case', { cases: OWNER_CASES.length });
  return unopened;
}

/** Writes the sign-ins, the unopened links and the pictures to send into the Admin's private folder. */
async function handOver(
  admin: Actor,
  members: ReadonlyMap<MemberRole, Actor>,
  unreleased: Actor,
  unopenedLinks: Record<string, string>,
): Promise<void> {
  const account = ({ email, password }: Actor) => ({ email, password });
  const facts = {
    address: STAGING_ORIGIN,
    organization: runOrganizationName(admin.runId),
    business: OWNER_BUSINESS.profile,
    admin: account(admin),
    members: Object.fromEntries([...members].map(([role, member]) => [role, account(member)])),
    adminWithoutAutomations: account(unreleased),
    unopenedLinks,
  };
  await withStagingBrowser(kit, async (page) => {
    for (const picture of PICTURES)
      writePrivate(admin.runId, `${picture}.jpg`, await drawPicture(page, picture));
  });
  kit.log('handed over', {
    file: writePrivate(admin.runId, 'owner-test.json', JSON.stringify(facts, null, 2)),
  });
}

async function setUp(): Promise<void> {
  const admin = await newActor((runId) => createPhotoAdmin(kit, runId));
  const org = await namedStep('onboarding', () => onboardReleasedAdmin(kit, admin));
  // The kit lets photos through only while the Admin is the one member, so the cases come first.
  const links = await withStagingBrowser(kit, (office) => prepareCases(office, org, admin), org);

  const members = new Map<MemberRole, Actor>();
  for (const role of MEMBER_ROLES)
    members.set(role, await newActor((runId) => createActor(kit, runId, role)));
  await namedStep('invitations', () =>
    withStagingBrowser(kit, async (page) => {
      await signIn(page, admin);
      await inviteMembers(page, members);
    }),
  );
  for (const [role, member] of members)
    await namedStep(`${role} joins`, () =>
      withStagingBrowser(kit, (page) => joinOrganization(kit, page, member, role, org)),
    );
  kit.log('members joined', { members: members.size });

  const unreleased = await newActor((runId) => createActor(kit, runId));
  await namedStep('business without automations', () =>
    withStagingBrowser(kit, (page) => onboardAdmin(kit, page, unreleased, 'card')),
  );
  await handOver(admin, members, unreleased, links);
  await keepForOwner(kit, [...members.values(), unreleased], admin);
}

const runsOf = (made: readonly Actor[]) => made.map((actor) => actor.runId).join(' ');
let kept = false;
try {
  await setUp();
  kept = true;
} catch (error) {
  // -- An incomplete business helps nobody: the setup reports the failure, removes its runs and exits nonzero.
  kit.log('photo-business failed', { reason: failureLine(kit, error) });
  const left = await cleanUpActors(kit, actors);
  // The sweep of old runs skips one that already carries the owner's mark: only its name removes it.
  if (left.length) kit.log('remove each with staging:cleanup -- --run', { runs: runsOf(left) });
}
kit.log('photo-business', { runs: runsOf(actors), result: kept ? 'kept' : 'failed' });
process.exitCode = kept ? 0 : 1;
