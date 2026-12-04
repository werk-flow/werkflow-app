// check:changed scans packages/*/package.json packages/*/src/**
import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from '@/lib/zod';
import { repositoryRoot } from './product-sources';

// Tier 2 for the bundle a workspace package adds to the cold start (performance.md, lab counts).
// A package without `sideEffects` keeps every module and re-export of it that a client chunk
// reaches: after the contracts package moved out of lib/, the field cold start loaded more
// scripts than main (werk-flow/werkflow-planning#693). A module listed here keeps its body, so
// the Zod members module, which turns off Zod's eval probe, stays listed.

const PACKAGES = resolve(repositoryRoot, 'packages');
const manifestSchema = z.object({ sideEffects: z.union([z.literal(false), z.array(z.string())]) });

function packageSideEffects(name: string): false | string[] {
  const manifest = manifestSchema.safeParse(
    JSON.parse(readFileSync(join(PACKAGES, name, 'package.json'), 'utf8')),
  );
  expect(manifest.success, `packages/${name}/package.json declares sideEffects: false or a list`).toBe(true);
  return manifest.success ? manifest.data.sideEffects : false;
}

test('every workspace package declares sideEffects, and each listed module exists', () => {
  const names = readdirSync(PACKAGES, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  expect(names.length).toBeGreaterThan(0);
  for (const { name } of names) {
    const sideEffects = packageSideEffects(name);
    for (const file of sideEffects || []) expect(existsSync(join(PACKAGES, name, file)), file).toBe(true);
  }
});

test('the Zod members module keeps its body, which turns off the eval probe', () => {
  expect(packageSideEffects('contracts')).toEqual(['./src/zod-members.ts']);
});
