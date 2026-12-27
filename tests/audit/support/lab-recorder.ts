import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Browser, type CDPSession, type Locator, type Page } from '@playwright/test';

import { LAB_ARCHIVE, LAB_MEASUREMENT_VERSION, labObservationSchema } from '../../../lib/testing/lab-record';
import { labMeasurementDigest, labWorkloadDigest } from '../../../lib/testing/lab-count-context';
import { getLabStep, type LabMetric, type LabRole, type LabStep } from '../../../lib/testing/lab-steps';
import {
  LIVE_READ_HELD_ATTRIBUTE,
  LIVE_READ_PENDING_ATTRIBUTE,
  REALTIME_REFRESH_COUNT_ATTRIBUTE,
  ROUTE_REFRESH_ATTRIBUTE,
} from '../../../lib/ui/route-refresh-signal';
import { workspaceAppOrigin } from '../../../lib/testing/runner/app-port';
import {
  clientReachedGateway,
  gatewayClientToken,
  ownGatewayRequests,
  type GatewayWindow,
} from '../../../lib/testing/gateway-clients';
import { requireEnv } from '../../golden/support/env';
import { currentRunKey, readRunManifest, runDirectory } from '../../golden/support/run-state';
import { settled } from '../../golden/support/steps/interaction';
import {
  expectStreamedContentRevealed,
  revealStreamedContentAfterEachLoad,
} from '../../golden/support/streamed-content';
import type { TestWorld } from '../../golden/support/world';
import labShiftBaseline from '../../../lib/testing/lab-shift-baseline.json';
import { installLabProbe, resetLabProbe, type LabProbeCounts } from './lab-probe';
import { expectNoShiftAfterUsable, installShiftRecorder, markUsable, resetShifts } from './layout-shifts';
import { trackLabNetwork, type LabNetwork } from './lab-network';
import { createPerformancePage, settleLiveShell } from './performance-steps';

// Records lab steps (docs/technical/performance.md). A step starts on a quiet
// page whose live shell has joined, runs the real user action, waits for the
// usable result, and ends when a loaded document's live shell has confirmed
// and caught up and the page is quiet again: settled, no request in flight,
// and none for QUIET_MS. A step that saves first waits for the live change of
// its own save (`ownChange` in lab-steps.ts), so the reads that follow it are
// inside the window. One record per step goes to lab-counts.ndjson in the run
// directory; the runner compares it with the reviewed references.
//
// Nothing moves once the step's result is usable (realtime-and-caching.md,
// "Feedback and stability"): from the usable result until the page is quiet,
// a layout shift fails the step, also one within 500 ms of the step's own
// input. lib/testing/lab-shift-baseline.json holds today's breaches, by step,
// with the reason; it only shrinks.

const REPOSITORY_ROOT = resolve(__dirname, '../../..');
/** Longer than a running save holds its own echo (lib/realtime/own-writes.ts) plus the Realtime debounce. */
const QUIET_MS = 2_000;
/** Ten times the usual delivery of a save's own live change, and past the live target (LIVE_TARGET_MS). */
const OWN_CHANGE_TIMEOUT_MS = 5_000;
const QUIET_TIMEOUT_MS = 30_000;
const IDLE_FRAMES = 180;
/** Per-step diagnosis in the run directory; never compared, never a reference. */
const LAB_DIAGNOSIS = 'lab-diagnosis.ndjson';

/**
 * Requests through the local Supabase gateway, read from its access log between two marker
 * requests. The gateway serves every checkout on the machine; only this checkout's browser and
 * server carry its token (lib/testing/gateway-clients.ts).
 */
type BackendLog = {
  /** Sends a marker request, by default from this process, and returns its line. */
  mark: (label: string, send?: (url: string) => Promise<unknown>) => Promise<number>;
  requestsBetween: (from: number, to: number) => GatewayWindow;
  linesBetween: (from: number, to: number) => string[];
  stop: () => void;
};

function followBackendLog(appOrigin: string): BackendLog {
  const projectId = readFileSync(resolve(REPOSITORY_ROOT, 'supabase/config.toml'), 'utf8').match(
    /^project_id\s*=\s*"([^"]+)"\s*$/m,
  )?.[1];
  if (!projectId) throw new Error('The lab backend count needs the local Supabase project id.');
  const lines: string[] = [];
  let buffer = '';
  const follower: ChildProcess = spawn(
    'docker',
    ['logs', '-f', '--tail', '0', `supabase_kong_${projectId}`],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const collect = (chunk: Buffer): void => {
    buffer += chunk.toString('utf8');
    const parts = buffer.split('\n');
    buffer = parts.pop() ?? '';
    lines.push(...parts);
  };
  // A follower that cannot start fails the step with its cause.
  let failure: Error | null = null;
  follower.on('error', (error) => {
    failure = error;
  });
  follower.stdout?.on('data', collect);
  follower.stderr?.on('data', collect);
  const gateway = new URL(requireEnv('NEXT_PUBLIC_SUPABASE_URL')).origin;
  return {
    mark: async (label, send = fetch) => {
      if (failure) throw new Error(`The gateway log follower could not start: ${failure.message}`);
      const token = `lab_marker=${label}`;
      await expect
        .poll(
          async () => {
            // A failed marker request fails the step: the count needs both markers.
            await send(`${gateway}/rest/v1/?${token}`);
            return lines.findIndex((line) => line.includes(token));
          },
          { message: 'The gateway log follower sees the marker request', timeout: 20_000, intervals: [500] },
        )
        .toBeGreaterThanOrEqual(0);
      return lines.findLastIndex((line) => line.includes(token));
    },
    requestsBetween: (from, to) => ownGatewayRequests(lines.slice(from + 1, to), appOrigin),
    linesBetween: (from, to) => lines.slice(from, to + 1),
    stop: () => {
      follower.kill();
    },
  };
}

export type LabSession = {
  page: Page;
  gotoForMeasurement: Page['goto'];
  role: LabRole;
  viewport: LabStep['viewport'];
  cpuThrottle: LabStep['cpuThrottle'];
  network: LabNetwork;
  cdp: CDPSession;
  backend: BackendLog;
  dispose: () => Promise<void>;
};

/**
 * The warm-up and the measured page, each proving its token reaches the gateway. A lost token
 * would count that client's requests as another checkout's: a step would measure fewer requests
 * than it made, and a ratchet would bank the fall. So the session fails before any step instead.
 */
async function openMeasuredPage(
  input: Parameters<typeof openLabSession>[0],
  step: LabStep,
  backend: BackendLog,
  appOrigin: string,
): Promise<{ page: Page; dispose: () => Promise<void>; cdp: CDPSession }> {
  // The warm-up reads the gateway through the served build.
  const warmupStart = await backend.mark(`warm-up-start-${Date.now()}`);
  const { page, dispose } = await createPerformancePage({
    browser: input.browser,
    baseUrl: input.baseURL,
    world: input.world,
    role: step.role,
  });
  try {
    const warmupEnd = await backend.mark(`warm-up-end-${Date.now()}`);
    if (!clientReachedGateway(backend.linesBetween(warmupStart, warmupEnd), appOrigin, 'server'))
      throw new Error(
        `No gateway request of the warm-up carried ${gatewayClientToken(appOrigin, 'server')}: serve the build with bun run test:server local, which loads lib/testing/runner/gateway-client-preload.mjs.`,
      );
    const cdp = await page.context().newCDPSession(page);
    // Appended, never replaced: the app reads the user agent (phone or desktop, the shortcut keys).
    const userAgent = await page.evaluate(() => navigator.userAgent);
    const browserToken = gatewayClientToken(appOrigin, 'browser');
    await cdp.send('Network.setUserAgentOverride', { userAgent: `${userAgent} ${browserToken}` });
    const probe = await backend.mark(`browser-probe-${Date.now()}`, (url) =>
      // An opaque answer: the page reads nothing from the gateway, the log records the request.
      page.evaluate((target) => fetch(target, { mode: 'no-cors' }).then(() => undefined), url),
    );
    if (!clientReachedGateway(backend.linesBetween(probe, probe), appOrigin, 'browser'))
      throw new Error(`The measured page's gateway request did not carry ${browserToken}.`);
    return { page, dispose, cdp };
  } catch (error) {
    await dispose();
    throw error;
  }
}

/**
 * A warm server and a fresh measured context with the role, viewport and CPU
 * profile of `profileStep`, the probe, the tracker and the CDP session.
 */
export async function openLabSession(input: {
  browser: Browser;
  baseURL: string | undefined;
  world: TestWorld;
  profileStep: string;
}): Promise<LabSession> {
  const step = getLabStep(input.profileStep);
  const appOrigin = new URL(input.baseURL ?? workspaceAppOrigin(REPOSITORY_ROOT)).origin;
  const backend = followBackendLog(appOrigin);
  const opened = await openMeasuredPage(input, step, backend, appOrigin).catch((error: unknown) => {
    backend.stop();
    throw error;
  });
  const { page, dispose, cdp } = opened;
  const gotoForMeasurement = page.goto.bind(page);
  revealStreamedContentAfterEachLoad(page);
  await page.setViewportSize(step.viewport);
  await installLabProbe(page);
  await installShiftRecorder(page);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: step.cpuThrottle });
  const network = await trackLabNetwork(cdp, appOrigin);
  return {
    page,
    gotoForMeasurement,
    role: step.role,
    viewport: step.viewport,
    cpuThrottle: step.cpuThrottle,
    network,
    cdp,
    backend,
    dispose: async () => {
      backend.stop();
      // best-effort: a closed page has detached its session already; dispose closes the context either way.
      await cdp.detach().catch(() => undefined);
      await dispose();
    },
  };
}

async function engineCounts(
  cdp: CDPSession,
): Promise<{ layoutCount: number; recalcStyleCount: number; taskSeconds: number }> {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const value = (name: string): number => metrics.find((metric) => metric.name === name)?.value ?? 0;
  return {
    layoutCount: value('LayoutCount'),
    recalcStyleCount: value('RecalcStyleCount'),
    taskSeconds: value('TaskDuration'),
  };
}

type PageMoment = {
  /** The route refreshes that Realtime events started in this document. */
  refreshes: number;
  /** A live read or a route refresh is queued or running. */
  refreshing: boolean;
  /** A dialog holds a live read back. */
  held: boolean;
  probe: LabProbeCounts | null;
};

/** One page call, so no refresh runs between the values. */
async function readPageMoment(page: Page): Promise<PageMoment> {
  return page.evaluate(
    ({ count, held, busy }) => {
      const root = document.documentElement;
      return {
        refreshes: Number(root.getAttribute(count) ?? '0'),
        refreshing: busy.some((attribute) => root.hasAttribute(attribute)),
        held: root.hasAttribute(held),
        probe: window.__werkflowLab?.read() ?? null,
      };
    },
    {
      count: REALTIME_REFRESH_COUNT_ATTRIBUTE,
      held: LIVE_READ_HELD_ATTRIBUTE,
      busy: [ROUTE_REFRESH_ATTRIBUTE, LIVE_READ_PENDING_ATTRIBUTE],
    },
  );
}

/**
 * What moved while an end of the step was taken, after the network's `quietActivity`. A refresh is
 * marked before it is counted and sends its request. Elapsed quiet cannot tell: the gateway mark may
 * take longer than QUIET_MS.
 */
function movedSince(quietActivity: number, moment: PageMoment, network: LabNetwork): string | null {
  if (moment.refreshing) return 'a live read or route refresh is queued or running';
  return network.activity() === quietActivity
    ? null
    : 'a request or live change while the end of the step was taken';
}

/**
 * Takes one end of a step on a quiet page: settled, nothing in flight, and no request or live change
 * for QUIET_MS. Taking it needs several round trips, so `take` says what moved meanwhile.
 * If something did, the page settles again and the end is taken anew: a live refresh, its request and
 * its gateway reads fall on one side together.
 * A page that never stays quiet is a finding.
 */
async function takeWhenQuiet<Taken extends { moving: string | null }>(
  session: LabSession,
  liveShell: boolean,
  take: (quietActivity: number) => Promise<Taken>,
): Promise<Taken> {
  const { page, network } = session;
  const clean: { taken: Taken | null } = { taken: null };
  await expect
    .poll(
      async () => {
        if (liveShell) await settleLiveShell(page);
        await settled(page);
        const inFlight = network.inFlight();
        if (inFlight.length) return `in flight: ${inFlight.join(', ')}`;
        if (network.quietForMs() < QUIET_MS) return 'recent request or live change';
        const quietActivity = network.activity();
        await page.evaluate(
          () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
        );
        const taken = await take(quietActivity);
        if (taken.moving) return taken.moving;
        clean.taken = taken;
        return 'quiet';
      },
      { message: 'The page never went quiet', timeout: QUIET_TIMEOUT_MS, intervals: [250] },
    )
    .toBe('quiet');
  if (!clean.taken) throw new Error('The page went quiet, but the end of the step was not taken.');
  return clean.taken;
}

/**
 * Waits for the live change of the step's own save. Without it the step has measured only a part of
 * its work, so it fails. A change committed before the step, such as a seeded row that arrives late, is
 * not the step's own. `savedSince` is this process's clock, the commit time the database's: the lab
 * runs against the local stack, whose container uses this machine's kernel clock (on macOS its VM
 * follows the host). The failure prints each change's delay, so clocks that disagree show.
 */
async function ownChangeArrived(
  network: LabNetwork,
  stepId: string,
  table: string,
  savedSince: number,
): Promise<void> {
  await expect
    .poll(
      () =>
        network.changed(table, savedSince)
          ? 'arrived'
          : `missing; in this step the channel said: ${network.channel().join('; ') || 'nothing'}`,
      {
        message: `${stepId}: the live change of its own save in ${table} arrives within ${OWN_CHANGE_TIMEOUT_MS} ms of the usable result`,
        timeout: OWN_CHANGE_TIMEOUT_MS,
        intervals: [100],
      },
    )
    .toBe('arrived');
}

/** Lets the page sit for IDLE_FRAMES animation frames, about three seconds: the trigger of an idle step. */
export async function idleFrames(page: Page): Promise<void> {
  await page.evaluate(
    (frames) =>
      new Promise<void>((done) => {
        let left = frames;
        const next = (): void => {
          left -= 1;
          if (left <= 0) done();
          else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
    IDLE_FRAMES,
  );
}

function delta(before: number, after: number): number {
  // A cross-process navigation starts the engine counters again.
  return Math.round(after >= before ? after - before : after);
}

/** A step runs inside a recorded run; a missing manifest fails the step instead of recording no build. */
function currentBuildId(): string | null {
  return readRunManifest(currentRunKey()).buildId;
}

/**
 * Records one lab step. Pass a user action as `trigger` or measure a
 * document load with `navigateTo`. The `usable` locator marks a result
 * committed by the client. The optional `rows` callback reads the rendered
 * row count from the list's `data-usable-count`.
 */
export async function recordLabStep(
  session: LabSession,
  stepId: string,
  options: { usable: Locator; rows?: () => Promise<number> } & (
    | { trigger: () => Promise<unknown>; navigateTo?: never }
    | { navigateTo: string; trigger?: never }
  ),
): Promise<void> {
  const step = getLabStep(stepId);
  if (
    step.role !== session.role ||
    step.cpuThrottle !== session.cpuThrottle ||
    step.viewport.width !== session.viewport.width ||
    step.viewport.height !== session.viewport.height
  )
    throw new Error(`${stepId} is registered for another role, viewport or CPU profile than this session.`);
  const { page, network, cdp, backend } = session;
  const loaded = page.url() !== 'about:blank';
  const takeStart = async (quietActivity: number) => {
    const mark = await backend.mark(`${stepId}-start-${Date.now()}`);
    const engine = await engineCounts(cdp);
    await resetLabProbe(page);
    await resetShifts(page);
    const moment = await readPageMoment(page);
    const moving = movedSince(quietActivity, moment, network);
    // Directly after the page call: a refresh queued since then waits out REALTIME_DEBOUNCE_MS first.
    if (!moving) network.reset();
    return { moving, mark, engine, moment };
  };
  const start = loaded ? await takeWhenQuiet(session, true, takeStart) : await takeStart(network.activity());
  let documents = 0;
  const onDocument = (): void => {
    documents += 1;
  };
  page.on('domcontentloaded', onDocument);
  const started = Date.now();
  if (options.navigateTo !== undefined) {
    await session.gotoForMeasurement(options.navigateTo);
  } else {
    await options.trigger();
  }
  await expect(options.usable).toBeVisible({ timeout: 30_000 });
  const wallClockMs = Date.now() - started;
  await markUsable(page);
  if (step.ownChange) await ownChangeArrived(network, stepId, step.ownChange, started);
  // A loaded document's database listener can confirm up to
  // POSTGRES_CONFIRMATION_TIMEOUT_MS (lib/realtime/channel-subscription.ts)
  // after join, past QUIET_MS, and only then starts the join catch-up. Every
  // lab route renders in the app shell, whose live shell the start of the
  // next step settles too; a document without one fails this wait.
  const end = await takeWhenQuiet(session, documents > 0, async (quietActivity) => {
    const engine = await engineCounts(cdp);
    const moment = await readPageMoment(page);
    const traffic = network.read();
    const channel = network.channel();
    const mark = await backend.mark(`${stepId}-end-${Date.now()}`);
    return { moving: movedSince(quietActivity, moment, network), engine, moment, traffic, channel, mark };
  });
  page.off('domcontentloaded', onDocument);
  // A dialog opened before the live shell settled holds the views' catch-up;
  // a step that closes the dialog would count that released read as its own.
  if (start.moment.held && !documents && !end.moment.held)
    throw new Error(
      `${stepId} released a live read that a dialog held since before the step: settle the page (settleLiveShell) before you open the dialog.`,
    );
  const { traffic } = end;
  const { probe } = end.moment;
  if (!probe) throw new Error('The lab probe is not installed on this document.');
  if (probe.unobserved.length)
    throw new Error(
      `${stepId}: measurement missing, the browser reports no ${probe.unobserved.join(', ')} entries.`,
    );
  const echoRenders = end.moment.refreshes - (documents ? 0 : start.moment.refreshes);
  const gatewayWindow = backend.requestsBetween(start.mark, end.mark);
  const backendRequests = gatewayWindow.own;
  const rows = options.rows ? await options.rows() : null;
  // Before the reveal, which may move content the test itself streamed in.
  await expectNoShiftAfterUsable(page, stepId, stepId in SHIFT_BASELINE);
  // Finish the reveal after taking every sample and before returning the page.
  if (documents) await expectStreamedContentRevealed(page);
  const counts: Record<LabMetric, number> = {
    requests: traffic.requests,
    routeRenders: traffic.routeRenders - echoRenders,
    echoRenders,
    actionRoundTrips: traffic.actionRoundTrips,
    backgroundReads: traffic.backgroundReads,
    prefetches: traffic.prefetches,
    backendRequests: backendRequests.length,
    reactCommits: probe.reactCommits,
    componentRenders: probe.componentRenders,
    domMutations: probe.domMutations,
    layoutCount: delta(start.engine.layoutCount, end.engine.layoutCount),
    recalcStyleCount: delta(start.engine.recalcStyleCount, end.engine.recalcStyleCount),
    longTasks: probe.longTasks,
    longAnimationFrames: probe.longAnimationFrames,
  };
  const routeShape = traffic.routeRenderRequests[0];
  const browser = page.context().browser();
  if (!browser) throw new Error('A lab step requires an owned browser context.');
  const directory = runDirectory(currentRunKey());
  const observation = labObservationSchema.parse({
    stepId,
    stepVersion: step.version,
    labMeasurementVersion: LAB_MEASUREMENT_VERSION,
    buildId: currentBuildId(),
    context: {
      measurementDigest: labMeasurementDigest(REPOSITORY_ROOT, step),
      workloadDigest: labWorkloadDigest(REPOSITORY_ROOT, directory),
      browser: browser.browserType().name(),
      browserVersion: browser.version(),
      viewport: session.viewport,
      cpuThrottle: session.cpuThrottle,
      role: session.role,
      backend: process.env.WERKFLOW_TEST_TARGET === 'cloud' ? 'cloud' : 'local',
    },
    counts,
    payloads: traffic.payloads.map((payload) =>
      rows !== null && payload.shape === routeShape ? { ...payload, rows } : payload,
    ),
    wallClockMs,
    recordedAt: new Date().toISOString(),
  });
  mkdirSync(directory, { recursive: true });
  appendFileSync(resolve(directory, LAB_ARCHIVE), `${JSON.stringify(observation)}\n`);
  // Diagnosis beside the evidence: which requests rendered the route and which
  // gateway paths the server read, by method and path only.
  const backendByPath: Record<string, number> = {};
  for (const request of backendRequests) backendByPath[request] = (backendByPath[request] ?? 0) + 1;
  appendFileSync(
    resolve(directory, LAB_DIAGNOSIS),
    `${JSON.stringify({ stepId, routeRenders: traffic.routeRenderRequests, sequence: traffic.sequence, channel: end.channel, longTaskMs: Math.round(probe.longTaskMs), mainThreadMs: Math.round((end.engine.taskSeconds - start.engine.taskSeconds) * 1000), backendByPath, missingRows: traffic.missingRows, duplicateReads: traffic.duplicateReads, otherGatewayClients: gatewayWindow.foreign })}\n`,
  );
  // A repeat of the same answer is a read the app did not need, whatever the step's references allow.
  if (traffic.duplicateReads.length)
    throw new Error(`${stepId} read the same answer again: ${traffic.duplicateReads.join('; ')}.`);
  test.info().annotations.push({
    type: 'lab-step',
    description: `${stepId}: ${wallClockMs} ms, ${counts.routeRenders} route renders, ${counts.requests} requests`,
  });
}

/** Steps whose content still moves after usable, with the reason. */
const SHIFT_BASELINE: Readonly<Record<string, { reason: string }>> = labShiftBaseline;
