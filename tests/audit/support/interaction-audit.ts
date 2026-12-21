import { appendFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import { breachKey, measureInteractions } from '../../../lib/testing/interaction-audit/measure';
import baseline from '../../../lib/testing/interaction-audit/baseline.json';
import { currentRunKey, runDirectory } from '../../golden/support/run-state';

type AuditIdentity = Parameters<typeof measureInteractions>[1];

/** Fail on new breaches; the run keeps measured keys for the UI waves. */
export async function expectInteractionFeedback(
  page: Page,
  identity: AuditIdentity,
  scope?: Locator,
): Promise<void> {
  // A route's captures (its tabs and filters) share their page controls; a dialog capture shares none.
  const shared = scope ? identity : { ...identity, route: new URL(page.url()).pathname };
  const breaches = await measureInteractions(page, shared, scope);
  const directory = resolve(runDirectory(currentRunKey()), 'interaction-audit');
  mkdirSync(directory, { recursive: true });
  appendFileSync(resolve(directory, 'breaches.ndjson'), `${JSON.stringify({ identity, breaches })}\n`);
  const allowed: Readonly<Record<string, string>> = baseline;
  expect
    .soft(
      breaches.filter((entry) => !(breachKey(entry) in allowed)),
      `${identity.id}: first-frame and phone interaction breaches`,
    )
    .toEqual([]);
}
