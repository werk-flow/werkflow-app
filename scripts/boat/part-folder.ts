// Run in the PR checkout: makes the folder for the worktree of a further part of a split Boat plan
// and prints its path (docs/technical/boat-budget.md, "Use a machine well").
//   bun scripts/boat/part-folder.ts ~/scratch/<PR number>-part
import { resolve } from 'node:path';

import { makePartFolder } from '../../lib/testing/boat/part-folder';

const [prefix, ...rest] = process.argv.slice(2);
if (!prefix || prefix.startsWith('-') || rest.length)
  throw new Error('Usage: bun scripts/boat/part-folder.ts <path of the new folder, without its number>');
console.log(makePartFolder(process.cwd(), resolve(prefix)));
