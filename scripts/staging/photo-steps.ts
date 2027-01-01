import { expect, type Page } from '@playwright/test';

import { STAGING_ORIGIN } from '../../lib/testing/staging/boundary';
import { StagingFailure } from '../../lib/testing/staging/runs';
import {
  photoLinkAddress,
  photoLinkDialog,
  photoLinkMessageButton,
} from '../../tests/golden/support/steps/automations';
import { dismissDialog, hydrated, hydratedAndSettled } from '../../tests/golden/support/steps/interaction';
import {
  readDev,
  signIn,
  waitFor,
  withStagingBrowser,
  type Actor,
  type Kit,
  type RunOrganization,
} from './kit';
import { onboardAdmin } from './onboarding';

// Steps the photo journey and the owner's test business share.

const WAIT_MS = 30_000;

/** Onboards an Admin with the photo claim and waits until the staging app released automations for it. */
export async function onboardReleasedAdmin(kit: Kit, admin: Actor): Promise<RunOrganization> {
  const org = await withStagingBrowser(kit, (page) => onboardAdmin(kit, page, admin, 'card'));
  await waitFor(
    'automation release after signup (check the scheduled build and provisionPhotoJourneyRelease logs)',
    async () => {
      const [row] = await readDev(kit, org, { table: 'automation_releases', columns: ['organization_id'] });
      return row?.organization_id === org.id ? row : null;
    },
    WAIT_MS,
  );
  kit.log('automation release verified', { organization: org.id });
  return org;
}

/** Signs the actor in and opens „Automationen“ through the menu. */
export async function openAutomations(page: Page, actor: Actor): Promise<void> {
  await signIn(page, actor);
  await expect(page).toHaveURL(/\/dashboard/);
  await hydrated(page);
  await page.getByRole('link', { name: 'Automationen', exact: true }).click();
  await expect(page).toHaveURL(`${STAGING_ORIGIN}/automationen`);
  await hydratedAndSettled(page);
}

/** The link the open dialog just issued, which no printed line may hold. Closes the dialog. */
export async function issuedLink(kit: Kit, page: Page, customer: string): Promise<string> {
  const dialog = photoLinkDialog(page, customer);
  const message = await photoLinkMessageButton(dialog, 'E-Mail').getAttribute('href');
  const link = new URL(photoLinkAddress(message), STAGING_ORIGIN);
  kit.secrets.push(link.hash.slice(1));
  // The golden step returns only the path. Check the actual host before handing the link on.
  if (!new URL(message ?? '').searchParams.get('body')?.split('\n').includes(link.href))
    throw new StagingFailure('The customer link does not lead to staging.');
  await dismissDialog(dialog);
  return link.href;
}

/** Invented pictures. `dunkel` and `dunklesSchild` are too dark to read. */
export const PICTURES = [
  'dunkel',
  'dunklesSchild',
  'heizung',
  'typenschild',
  'anzeige',
  'bad',
  'tropfen',
] as const;
export type Picture = (typeof PICTURES)[number];

/** Draws a picture in the page, so no file with a real photo is ever needed. */
export async function drawPicture(page: Page, picture: Picture): Promise<Buffer> {
  const jpeg = await page.evaluate((name) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 800;
    const pen = canvas.getContext('2d');
    if (!pen) throw new Error('No canvas.');
    const box = (color: string, x: number, y: number, width: number, height: number) => {
      pen.fillStyle = color;
      pen.fillRect(x, y, width, height);
    };
    const write = (text: string, x: number, y: number, font: string, color = 'black') => {
      pen.fillStyle = color;
      pen.font = font;
      pen.fillText(text, x, y);
    };
    const drop = (x: number, y: number, size: number) => {
      pen.fillStyle = '#2f7fd0';
      pen.beginPath();
      pen.arc(x, y, size, 0, Math.PI);
      pen.lineTo(x, y - 2 * size);
      pen.closePath();
      pen.fill();
    };
    const nameplate = (paper: string, ink: string) => {
      box(paper, 20, 20, 1160, 760);
      [
        'HEIZKESSEL',
        'Hersteller: Musterfunke',
        'Modell: Nebel 42',
        'Baujahr: 2019',
        'Seriennummer: MF-123',
      ].forEach((line, index) => write(line, 70, 145 + 125 * index, 'bold 62px sans-serif', ink));
    };
    box('#080808', 0, 0, 1200, 800);
    if (name === 'typenschild') nameplate('white', 'black');
    else if (name === 'dunklesSchild') nameplate('#101010', '#171717');
    else if (name === 'anzeige') {
      box('#a4f5c2', 80, 120, 1040, 560);
      write('Störung', 160, 300, 'bold 90px monospace');
      write('E 42', 160, 555, 'bold 200px monospace');
    } else if (name === 'heizung') {
      box('#e9e4da', 0, 0, 1200, 800);
      box('#b9ab97', 0, 700, 1200, 100);
      for (const x of [440, 540, 640, 740]) box('#b87333', x, 520, 22, 180);
      box('#8a8a8a', 560, 0, 80, 90);
      box('#fbfbfb', 380, 90, 440, 440);
      pen.strokeStyle = '#555555';
      pen.lineWidth = 6;
      pen.strokeRect(380, 90, 440, 440);
      box('#a4f5c2', 500, 380, 200, 70);
      write('E 42', 545, 432, 'bold 48px monospace');
      write('Musterfunke', 460, 180, 'bold 50px sans-serif');
    } else if (name === 'bad') {
      box('#dfeaf0', 0, 0, 1200, 800);
      box('#aebcc4', 0, 600, 1200, 200);
      box('#ffffff', 80, 480, 520, 190);
      write('Badewanne', 210, 590, 'bold 50px sans-serif', '#555555');
      box('#ffffff', 760, 380, 320, 90);
      box('#d5d5d5', 890, 470, 60, 190);
      box('#9a9a9a', 900, 320, 30, 60);
      write('Waschbecken', 770, 440, 'bold 44px sans-serif', '#555555');
    } else if (name === 'tropfen') {
      box('#e9e4da', 0, 0, 1200, 800);
      box('#b87333', 0, 220, 1200, 110);
      box('#8f5a28', 520, 190, 160, 170);
      for (const [x, y, size] of [
        [560, 450, 26],
        [640, 530, 32],
        [590, 620, 36],
      ] as const)
        drop(x, y, size);
      pen.fillStyle = '#7fb2e5';
      pen.beginPath();
      pen.ellipse(600, 730, 340, 40, 0, 0, 2 * Math.PI);
      pen.fill();
    }
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }, picture);
  if (!jpeg) throw new StagingFailure('Could not draw the JPEG.');
  return Buffer.from(jpeg, 'base64');
}

/** Hands the page a drawn picture through the phone's own file dialog. */
export async function choosePicture(phone: Page, picture: Picture): Promise<void> {
  const buffer = await drawPicture(phone, picture);
  const [picker] = await Promise.all([
    phone.waitForEvent('filechooser', { timeout: WAIT_MS }),
    phone.getByRole('button', { name: 'Foto aufnehmen oder auswählen' }).click(),
  ]);
  await picker.setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer });
}
