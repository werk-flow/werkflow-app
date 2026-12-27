import { resolve } from 'node:path';

import { expect, test } from '../golden/support/fixtures';
import { openPage } from '../golden/support/streamed-content';
import { seedCustomer } from '../golden/support/db/customers';
import { getDocumentStoragePathByName } from '../golden/support/db/documents';
import { seedJob } from '../golden/support/db/work';
import { getPendingInviteCode } from '../golden/support/db/shared';
import { getTimeCaptureState } from '../golden/support/db/time-tracking';
import { createCustomer } from '../golden/support/steps/customers';
import { uploadDocumentOnJobPage } from '../golden/support/steps/documents';
import {
  inviteMember,
  joinOrganizationViaInviteLink,
  loginViaUi,
  submitSignupForm,
} from '../golden/support/steps/organization';
import { visibleText, textInDom } from '../golden/support/steps/shared';
import { clockInOnJob, clockOut } from '../golden/support/steps/time-clock';
import { createJob } from '../golden/support/steps/work';
import { createSignedDownloadUrl } from '../../lib/storage/r2';
import { goldenTestEmail } from '../golden/support/seed';
import { artifactsDirectory } from '../golden/support/world';
import { expectLiveWithin } from '../golden/support/live';
import { getDevMigrationHistoryProblems } from '../../lib/testing/local-stack/dev-migration-history';
import { waitForDatabaseSubscription } from './support/realtime-readiness';
import { LEAKED_PASSWORD_MESSAGE } from './support/signup';

// Cloud canary suite (@CANARY) — ADR docs/decisions/0006-testing-architecture.md.
//
// Application logic is certified against the local Supabase stack. This suite
// exists for the behavior only the cloud can prove: real provider auth and
// session refresh, R2 byte round trips through signed URLs, Realtime delivery
// through cloud infrastructure, real Resend mail, the HaveIBeenPwned
// leaked-password rejection, and migration-history parity. Keep it short —
// the growth rule lives in docs/technical/testing.md. It only runs with
// target cloud (enforced by run-policy) against staging's Supabase and R2.

test.describe('Cloud-Canary @CANARY', () => {
  test('C1: Login und Session-Refresh über geschützte Navigationen', async ({ browser, world }) => {
    const context = await browser.newContext({ locale: 'de-DE' });
    try {
      const page = await openPage(context);
      await loginViaUi(page, {
        email: world.users.admin.email,
        password: world.users.admin.password,
      });
      // Protected-route middleware refreshes/rotates the Supabase session on
      // every navigation; none of them may bounce back to /login.
      for (const route of ['/auftraege', '/kalender', '/kunden', '/dashboard']) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        expect(new URL(page.url()).pathname).toBe(route);
      }
      await expect
        .poll(async () => (await context.cookies()).find((cookie) => cookie.name === 'current_org_id')?.value)
        .toBe(world.orgId);
    } finally {
      await context.close();
    }
  });

  test('C2: Direkter R2-Upload und Download-Roundtrip', async ({ adminPage, world }) => {
    await createJob(adminPage, {
      jobNumber: `CAN-${world.runId}-1`,
      title: `Canary Auftrag ${world.runId}`,
      assignEmployeeName: 'Emil',
    });
    await uploadDocumentOnJobPage(
      adminPage,
      `CAN-${world.runId}-1`,
      resolve(artifactsDirectory(), 'upload-fixture.pdf'),
      'upload-fixture',
    );
    // The browser PUT went straight to R2; prove the bytes are really there by
    // fetching them back over a signed download URL.
    const storagePath = await getDocumentStoragePathByName(world.orgId, 'upload-fixture');
    const downloadUrl = await createSignedDownloadUrl({ organizationId: world.orgId, path: storagePath });
    const response = await fetch(downloadUrl, {
      signal: AbortSignal.timeout(60_000),
    });
    expect(response.status).toBe(200);
    const bytes = await response.arrayBuffer();
    expect(bytes.byteLength).toBe(6 * 1024 * 1024);
  });

  test('C3: Realtime-Zustellung zwischen Sitzungen über die Cloud @FRESHNESS', async ({
    adminPage,
    bueroPage,
    world,
  }) => {
    // Both sessions settle before the measured write. Measure delivery on an
    // established database subscription: a socket join alone can still miss
    // the write and let a later catch-up masquerade as event delivery.
    // Initial/reconnect gap recovery has its own contracts. Each page's
    // readiness catch-up burst (attention counts, clock state, list read) must
    // also finish: the 2026-09-12 handoff diagnostic showed those reads and a
    // fresh sender navigation tripling backend query times inside the window.
    for (const page of [bueroPage, adminPage]) {
      await page.goto('/kunden');
      await waitForDatabaseSubscription(page);
      await page.waitForLoadState('networkidle');
    }
    const customerName = `Canary Realtime ${world.runId}`;
    await expect(textInDom(bueroPage, customerName)).toHaveCount(0);
    // No reload: the row must arrive through the Realtime subscription within
    // the cloud latency budget (D4); the measured time lands in the archive.
    await expectLiveWithin(visibleText(bueroPage, customerName), {
      label: 'canary C3 realtime cross-session',
      actingPage: adminPage,
      mutation: (beforeSubmit) =>
        createCustomer(adminPage, customerName, {
          beforeSubmit,
          navigate: false,
        }),
    });
  });

  test('C4: Einladung mit echter Resend-E-Mail und Beitritt', async ({ adminPage, browser, world }) => {
    // The success flash requires the edge function's real Resend call to
    // return 2xx — a failed send rolls the invite back and fails here.
    await inviteMember(adminPage, world.invitee.email, 'employee');
    const inviteCode = await getPendingInviteCode(world.orgId, world.invitee.email);
    const context = await browser.newContext({ locale: 'de-DE' });
    try {
      const page = await openPage(context);
      await joinOrganizationViaInviteLink(
        page,
        inviteCode,
        { email: world.invitee.email, password: world.invitee.password },
        world.orgId,
      );
    } finally {
      await context.close();
    }
  });

  test('C5: Organisationsgrenze hält gegen fremde Sitzung', async ({ outsiderPage, world }) => {
    // The test owns the records whose absence it proves.
    const customerName = `Canary Grenze ${world.runId}`;
    const jobNumber = `CAN-${world.runId}-C5`;
    await seedCustomer({ orgId: world.orgId, actorId: world.users.admin.id, name: customerName });
    await seedJob({
      orgId: world.orgId,
      actorId: world.users.admin.id,
      jobNumber,
      title: `Canary Grenzauftrag ${world.runId}`,
    });
    await outsiderPage.goto('/kunden');
    await expect(textInDom(outsiderPage, customerName)).toHaveCount(0);
    await outsiderPage.goto('/auftraege');
    await expect(textInDom(outsiderPage, jobNumber)).toHaveCount(0);
  });

  test('C6: Ein- und Ausstempeln mit persistierter kanonischer Sitzung', async ({ employeePage, world }) => {
    const before = await getTimeCaptureState(world.orgId, world.users.employee.id);
    const previousSessionIds = new Set(before.sessions.map((session) => session.id));
    const previousSegmentIds = new Set(before.segments.map((segment) => segment.id));
    await clockInOnJob(employeePage);
    await clockOut(employeePage);
    const after = await getTimeCaptureState(world.orgId, world.users.employee.id);
    const newSessions = after.sessions.filter((session) => !previousSessionIds.has(session.id));
    const newSegments = after.segments.filter((segment) => !previousSegmentIds.has(segment.id));
    expect(newSessions).toHaveLength(1);
    expect(newSessions[0]).toMatchObject({ status: 'closed' });
    expect(newSessions[0]?.ended_at).not.toBeNull();
    expect(newSegments).toHaveLength(1);
    expect(newSegments[0]).toMatchObject({
      kind: 'work',
      allocation_kind: 'unallocated',
    });
    expect(newSegments[0]?.job_id).toBeNull();
    expect(newSegments[0]?.ended_at).not.toBeNull();
    expect(after.legacyEntries).toHaveLength(before.legacyEntries.length);
  });

  test('C7: Server-Action-Schreibvorgang mit persistiertem Read-back', async ({ adminPage, world }) => {
    const customerName = `Canary Kunde ${world.runId}`;
    await createCustomer(adminPage, customerName);
    // Fresh navigation: the row must come from server-rendered persisted
    // state, not the optimistic echo.
    await adminPage.goto('/kunden');
    await expect(visibleText(adminPage, customerName)).toBeVisible();
  });

  test('C8: HIBP-Ablehnung kompromittierter Passwörter mit deutscher Meldung', async ({ browser, world }) => {
    const context = await browser.newContext({ locale: 'de-DE' });
    try {
      const page = await openPage(context);
      await page.goto('/signup');
      await page.waitForLoadState('networkidle');
      await submitSignupForm(page, {
        firstName: 'Canary',
        lastName: `Hibp-${world.runId}`,
        email: goldenTestEmail('gg-hibp', world.runId),
        // Meets every client-side rule (length, cases, digit) but is one of the
        // most common breached passwords — only HaveIBeenPwned rejects it.
        password: 'Password123',
      });
      await expect(visibleText(page, LEAKED_PASSWORD_MESSAGE)).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('C9: Die Migrationsversionen auf Staging stimmen mit dem Repository überein', async () => {
    expect(await getDevMigrationHistoryProblems()).toEqual([]);
  });
});
