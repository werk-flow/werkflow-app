import { resolve } from 'node:path';

const files = process.argv.slice(2);
const targets = files.length ? files : ['**/*.{ts,tsx,mjs,js,cjs,json,jsonc,css}'];
const child = Bun.spawn(
  [
    resolve(import.meta.dir, '../node_modules/.bin/prettier'),
    '--check',
    '--log-level',
    'warn',
    '--ignore-unknown',
    ...targets,
  ],
  { stdio: ['ignore', 'inherit', 'inherit'] },
);
process.exitCode = await child.exited;
