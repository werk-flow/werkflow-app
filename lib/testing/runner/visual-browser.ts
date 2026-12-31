import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { webkit, type Browser } from '@playwright/test';
import { z } from 'zod';

/**
 * Visual references and acceptance captures compare pixels, and font
 * rasterization differs between operating systems and font packages. Their
 * browser therefore always runs in Playwright's official image at the
 * repository's Playwright version, on linux/amd64 even on an arm64 Mac, so a
 * workstation, a MacBook and CI render the same pixels. The test runner stays
 * on the host and drives the browser through Playwright's run-server;
 * `exposeNetwork` routes the browser's loopback requests (the app and the
 * local Supabase stack) back through the runner.
 */
const VISUAL_SPEC_DIRECTORY = 'tests/audit/visual/';
const ACCEPTANCE_SPEC = /^tests\/audit\/visual\/acceptance-[^/]+\.spec\.ts$/;
/** Mounted as the image's local fontconfig for acceptance captures: text in grayscale, as the mockup renders. */
const GRAYSCALE_FONTCONFIG = 'lib/testing/runner/visual-browser-grayscale.conf';
const SERVER_PORT = 3333;
const READY_TIMEOUT_MS = 60_000;

const packageSchema = z.object({ version: z.string().regex(/^\d+\.\d+\.\d+$/) });

/** The image pinned to the installed Playwright, so its browser build is the one the client expects. */
export function visualBrowserImage(repositoryRoot: string): string {
  const { version } = packageSchema.parse(
    JSON.parse(readFileSync(resolve(repositoryRoot, 'node_modules/playwright-core/package.json'), 'utf8')),
  );
  return `mcr.microsoft.com/playwright:v${version}-noble`;
}

/**
 * Whether a selection renders in the pinned image: a run of visual specs only.
 * A run that mixes them with other specs is refused, because the other specs
 * measure and must keep the host browser.
 */
export function selectsVisualBrowser(selectedFiles: readonly string[]): boolean {
  const visual = selectedFiles.filter((file) => file.startsWith(VISUAL_SPEC_DIRECTORY));
  if (!visual.length) return false;
  if (visual.length !== selectedFiles.length)
    throw new Error(
      `Visual specs (${VISUAL_SPEC_DIRECTORY}) render in the pinned Playwright image, the other specs on the host. Select them in separate runs.`,
    );
  return true;
}

/**
 * How the selected visual specs smooth text. Acceptance captures stand beside the signed-off mockup renders,
 * which smooth text in grayscale; the visual references keep the image's RGB subpixels they were recorded
 * with. One run renders one way, so a run that mixes them is refused.
 */
export function visualTextSmoothing(selectedFiles: readonly string[]): 'grayscale' | 'subpixel' {
  const visual = selectedFiles.filter((file) => file.startsWith(VISUAL_SPEC_DIRECTORY));
  const acceptance = visual.filter((file) => ACCEPTANCE_SPEC.test(file));
  if (acceptance.length && acceptance.length !== visual.length)
    throw new Error(
      'Acceptance captures render text in grayscale and the visual references in RGB subpixels. Select them in separate runs.',
    );
  return acceptance.length ? 'grayscale' : 'subpixel';
}

function docker(args: readonly string[], timeoutMs = 120_000): string {
  return execFileSync('docker', args, { encoding: 'utf8', timeout: timeoutMs }).trim();
}

/** A new machine pulls the large image once; that pull gets its own bound, the start keeps 120 s. */
function ensureImage(image: string): void {
  try {
    docker(['image', 'inspect', '--format', '{{.Id}}', image]);
  } catch {
    // inspect exits 1 for an image this machine has not pulled yet.
    console.info(`[werkflow-test] Pulling ${image} once for the visual captures.`);
    docker(['pull', '--platform', 'linux/amd64', image], 30 * 60_000);
  }
}

/**
 * The container's `docker run` arguments: the port published on the host's loopback only, the container on
 * Docker's default bridge, never the host's network. The server takes no client's launch arguments or
 * executable (no --unsafe), so a page that reaches the port can only drive a browser as Playwright allows.
 */
export function visualBrowserRunArguments(
  repositoryRoot: string,
  image: string,
  smoothing: 'grayscale' | 'subpixel',
): string[] {
  return [
    'run',
    '--detach',
    '--rm',
    '--init',
    '--ipc=host',
    '--platform',
    'linux/amd64',
    '--publish',
    `127.0.0.1::${SERVER_PORT}`,
    // The client's own playwright-core serves the protocol, so server and client cannot drift.
    '--volume',
    `${resolve(repositoryRoot, 'node_modules/playwright-core')}:/opt/playwright-core:ro`,
    ...(smoothing === 'grayscale'
      ? ['--volume', `${resolve(repositoryRoot, GRAYSCALE_FONTCONFIG)}:/etc/fonts/local.conf:ro`]
      : []),
    image,
    'node',
    '/opt/playwright-core/cli.js',
    'run-server',
    '--port',
    String(SERVER_PORT),
    '--host',
    '0.0.0.0',
  ];
}

/**
 * Starts the pinned browser server and returns the environment that points
 * Playwright at it, with the stop that removes the container by its id.
 */
export async function startVisualBrowser(
  repositoryRoot: string,
  smoothing: 'grayscale' | 'subpixel',
): Promise<{
  environment: Readonly<Record<'PW_TEST_CONNECT_WS_ENDPOINT' | 'PW_TEST_CONNECT_EXPOSE_NETWORK', string>>;
  stop: () => void;
}> {
  const image = visualBrowserImage(repositoryRoot);
  ensureImage(image);
  const containerId = docker(visualBrowserRunArguments(repositoryRoot, image, smoothing));
  const stop = (): void => {
    try {
      docker(['rm', '--force', containerId]);
    } catch (error) {
      // -- Container teardown failure is reported after the browser operation; it grants no passing proof.
      console.error(
        `[werkflow-test] Could not remove the visual browser container ${containerId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };
  try {
    const published = docker(['port', containerId, `${SERVER_PORT}/tcp`]).split('\n')[0] ?? '';
    const hostPort = /:(\d+)$/.exec(published)?.[1];
    if (!hostPort) throw new Error(`The visual browser container published no port: ${published}`);
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (!docker(['logs', containerId]).includes('Listening on')) {
      if (Date.now() > deadline)
        throw new Error(`The visual browser in ${image} did not start within ${READY_TIMEOUT_MS / 1000} s.`);
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
    }
    console.info(`[werkflow-test] Visual captures render in ${image}.`);
    return {
      environment: {
        PW_TEST_CONNECT_WS_ENDPOINT: `ws://127.0.0.1:${hostPort}/`,
        PW_TEST_CONNECT_EXPOSE_NETWORK: '<loopback>',
      },
      stop,
    };
  } catch (error) {
    stop();
    throw error;
  }
}

/**
 * Starts WebKit in the pinned browser server and opens its first page, the slow half of a start.
 * Playwright bounds neither, so both share the server's own readiness limit.
 */
export async function startWebkit(endpoint: string): Promise<Browser> {
  const start = async (): Promise<Browser> => {
    const browser = await webkit.connect(endpoint, { exposeNetwork: '<loopback>' });
    const first = await browser.newPage();
    await first.close();
    return browser;
  };
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`It opened no page within ${READY_TIMEOUT_MS / 1000} s.`)),
      READY_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([start(), late]);
  } catch (cause) {
    throw new Error('WebKit did not start in the pinned browser server.', { cause });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether a Playwright run with these arguments may run `spec`, an absolute path. Playwright matches a
 * file argument as a pattern without case, literal or as exactFileFilter writes it. A trailing grep
 * narrows the titles in those files. Keep WebKit for other options, line numbers or no file filter.
 */
export function selectsSpec(args: readonly string[], spec: string): boolean {
  const option = args.at(-2);
  const files = option === '-g' || option === '--grep' ? args.slice(0, -2) : args;
  return (
    !files.length ||
    files.some((file) => file.startsWith('-') || !/\.ts\$?$/.test(file) || new RegExp(file, 'i').test(spec))
  );
}
