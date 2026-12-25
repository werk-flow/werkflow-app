import 'server-only';

import { NextResponse } from 'next/server';
import { APP_HEADERS, type AppPlatform } from '@werkflow/contracts/app-headers';
import { UPDATE_REQUIRED } from '@werkflow/contracts/outcomes';

// The minimum version of the phone app (decision records 0010 and 0013). It is
// compatibility, never authorization: whoever leaves the headers out passes,
// so no access decision may depend on it.

type Version = readonly [major: number, minor: number, patch: number];

/**
 * The oldest version of each platform's app the server still answers. Raise one only after its
 * replacement reached every affected user. `0.1.0` is the app's first version: it refuses none.
 */
const MINIMUM_VERSIONS: Record<AppPlatform, Version> = {
  android: [0, 1, 0],
  ios: [0, 1, 0],
};

function minimumFor(platform: string | null): Version | null {
  return platform === 'android' || platform === 'ios' ? MINIMUM_VERSIONS[platform] : null;
}

function readVersion(value: string | null): Version | null {
  const parts = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/.exec(value ?? '');
  return parts && [Number(parts[1]), Number(parts[2]), Number(parts[3])];
}

function isBelow(version: Version, minimum: Version): boolean {
  const [major, minor, patch] = minimum;
  if (version[0] !== major) return version[0] < major;
  if (version[1] !== minor) return version[1] < minor;
  return version[2] < patch;
}

/**
 * The answer to an app below its platform's minimum, or null when the request goes on. Every
 * handler under `app/api/field-sync/v1/` calls it before anything else.
 *
 * A request that names no platform or version it can read goes on, as the web's does. Refusing it
 * would lock out an app that may be new enough, and an update would not free it.
 */
export function refuseOutdatedApp(request: Request): NextResponse | null {
  const minimum = minimumFor(request.headers.get(APP_HEADERS.platform));
  const version = readVersion(request.headers.get(APP_HEADERS.version));
  if (!minimum || !version || !isBelow(version, minimum)) return null;
  return NextResponse.json(UPDATE_REQUIRED, {
    status: 426,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
