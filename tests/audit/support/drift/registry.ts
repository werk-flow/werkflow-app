import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { z } from '../../../../lib/zod';

const reference = z.object({ markup: z.string().min(1), glyphs: z.array(z.string()).min(1) });

/** The registry's parts in every size, rendered, and the icons Grundlagen shows (registry-render.tsx). */
type GrundlagenReference = z.infer<typeof reference>;

let rendered: GrundlagenReference | undefined;

/** Renders the reference once per worker. Bun renders it, because Playwright compiles JSX for its component tests. */
export function grundlagenReference(): GrundlagenReference {
  if (rendered) return rendered;
  const result = spawnSync('bun', [resolve(__dirname, 'registry-render.tsx')], {
    cwd: resolve(__dirname, '../../../..'),
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(`The Grundlagen reference did not render: ${result.stderr}`);
  rendered = reference.parse(JSON.parse(result.stdout));
  return rendered;
}

/**
 * Places the probes, the registry's parts in every size, hidden in the page at its width and density, for
 * grundlagenFindings (lib/testing/drift/grundlagen.ts) to measure against; it takes them away.
 */
export async function placeGrundlagenProbes(page: Page): Promise<void> {
  await page.evaluate((markup) => {
    const host = document.createElement('div');
    host.setAttribute('data-drift-probes', '');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;pointer-events:none';
    host.innerHTML = markup;
    document.body.append(host);
  }, grundlagenReference().markup);
}
