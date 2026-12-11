// check:changed scans package.json packages/*/package.json instrumentation.ts next.config.*
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from '@/lib/zod';

// An OMD product request carries the organization's customer number and the
// article number in its query string (lib/inventory/omd/client.ts), as the
// public 1.1.0 definition asks. That URL must never reach a trace or a log.
// lib/logging.ts never receives it: the client logs only a fixed code, the
// HTTP status and the wholesaler key. Outbound URLs reach a trace only through
// an OpenTelemetry setup: Next.js records fetch spans only once a tracer is
// registered, and Vercel traces only through `registerOTel` (@vercel/otel) in
// instrumentation.ts. WerkFlow registers none, so no instrumentation in use
// records the URL. This test fails the day one is added: that change must
// first keep the OMD addresses out (`ignoreUrls` for the known wholesalers'
// OMD hosts, or a span processor that drops the query), and then adjust this test.

const root = resolve(import.meta.dir, '../../..');
const TRACING_PACKAGES =
  /^(@opentelemetry\/|@vercel\/otel$|@sentry\/|dd-trace$|newrelic$|@datadog\/|@highlight-run\/|@baselime\/|@axiomhq\/|@honeycombio\/|@logtail\/next$|next-axiom$)/;

const manifestSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  optionalDependencies: z.record(z.string(), z.string()).optional(),
});

function dependencyNames(path: string): string[] {
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  return [manifest.dependencies, manifest.devDependencies, manifest.optionalDependencies].flatMap((entries) =>
    Object.keys(entries ?? {}),
  );
}

test('no tracing package is installed that could record an OMD request URL with its customer number', () => {
  const manifests = [
    resolve(root, 'package.json'),
    ...readdirSync(resolve(root, 'packages')).map((name) => resolve(root, 'packages', name, 'package.json')),
  ];
  const tracing = manifests.flatMap((path) =>
    dependencyNames(path).filter((name) => TRACING_PACKAGES.test(name)),
  );
  expect(tracing).toEqual([]);
});

test('the server registers no tracer and logs no fetched URL, so an OMD request URL reaches no trace', () => {
  const instrumentation = readFileSync(resolve(root, 'instrumentation.ts'), 'utf8');
  expect(instrumentation).not.toMatch(/registerOTel|NodeSDK|TracerProvider|opentelemetry|Sentry/);
  const nextConfig = readdirSync(root).find((name) => /^next\.config\.(ts|mjs|js)$/.test(name));
  expect(nextConfig).toBeDefined();
  // Next.js prints fetched URLs only with `logging.fetches`.
  expect(readFileSync(resolve(root, nextConfig ?? ''), 'utf8')).not.toMatch(/fetches\s*:/);
});
