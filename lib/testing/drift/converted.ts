// check:changed scans lib/testing/drift/converted/*.json
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from '../../zod';
import listedFiles from './converted-files.json';

// The converted pages, one file each, so that two PRs that convert different pages edit no common line
// (docs/technical/drift-guard.md, "One file per converted page"). A page file names the screens the page
// draws, one per role or state, the files that draw them, and their picked layout. Its name is its first
// screen's id. converted-files.json and the layout modules hold the pages converted before.

const PAGE = z.strictObject({
  screens: z.array(z.string()).min(1),
  files: z.array(z.string()).min(1),
  /** lib/testing/drift/layouts.ts reads it. */
  layout: z.unknown(),
  /** Why the layout is as it is, where the page does not show it. */
  note: z.string().exactOptional(),
});

// RUNTIME_LOADED_SUPPORT (lib/testing/selection/group-selection.ts) names this folder, so a changed page
// file selects every test that reads it.
const FOLDER = join(__dirname, 'converted');

// Finder leaves its .DS_Store in a folder. A hidden page file counts, and its name fails (drift-screens.test.ts).
export const CONVERTED_PAGES = readdirSync(FOLDER)
  .filter((file) => file.endsWith('.json'))
  .toSorted()
  .map((file) => ({ file, ...PAGE.parse(JSON.parse(readFileSync(join(FOLDER, file), 'utf8'))) }));

/** The files each converted screen draws, wherever its entry stands. */
export const CONVERTED_FILES: Readonly<Record<string, readonly string[]>> = {
  ...listedFiles,
  ...Object.fromEntries(
    CONVERTED_PAGES.flatMap(({ screens, files }) => screens.map((screen) => [screen, files])),
  ),
};
