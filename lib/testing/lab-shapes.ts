import { DYNAMIC_PHONE_ROUTES, MANAGER_PHONE_ROUTES } from './selection/mobile-route-inventory';

/**
 * Names the request shapes of a lab step (docs/technical/performance.md,
 * "Payload budgets"), so a payload reference compares the same request across
 * worlds whose ids and numbers differ. The route list has one home, the
 * route inventory of the layout audit.
 */

const STATIC_ROUTES: readonly string[] = MANAGER_PHONE_ROUTES;
const DYNAMIC_ROUTES: readonly string[] = DYNAMIC_PHONE_ROUTES;

function matchesPattern(pattern: string, segments: readonly string[]): boolean {
  const parts = pattern.split('/').filter(Boolean);
  return (
    parts.length === segments.length &&
    parts.every((part, index) => (part.startsWith('[') && part.endsWith(']')) || part === segments[index])
  );
}

/** The inventory route a pathname renders; a path outside the inventory keeps its static segments only. */
export function routePattern(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (STATIC_ROUTES.includes(path)) return path;
  const segments = path.split('/').filter(Boolean);
  const dynamic = DYNAMIC_ROUTES.find((pattern) => matchesPattern(pattern, segments));
  if (dynamic) return dynamic;
  return `/${segments.map((segment) => (/\d/.test(segment) ? '[id]' : segment)).join('/')}`;
}

export type RequestDescription = {
  method: string;
  url: string;
  resourceType: string;
  headers: Readonly<Record<string, string>>;
  /** The app's origin; a request to another origin (the browser's own Supabase calls) is named by its path. */
  appOrigin?: string;
};

/** The shape key of one request. Query values never enter a key, except the background-read kind. */
export function payloadShape(request: RequestDescription): string {
  const url = new URL(request.url);
  if (request.appOrigin !== undefined && url.origin !== request.appOrigin)
    return `direct:${url.pathname.replace(/\/[0-9a-f-]{36}(?=\/|$)/g, '/[id]')}`;
  const route = routePattern(url.pathname);
  if (request.resourceType === 'document') return `document:${route}`;
  if (request.method === 'POST' && request.headers['next-action']) return `action:${route}`;
  if (request.method === 'GET' && request.headers['rsc'] === '1')
    return request.headers['next-router-prefetch'] || request.headers['next-router-segment-prefetch']
      ? `prefetch:${route}`
      : `route:${route}`;
  if (url.pathname === '/api/background-read')
    return `background:${url.searchParams.get('kind') ?? 'unknown'}`;
  if (url.pathname.startsWith('/api/')) return `api:${url.pathname}`;
  if (['script', 'stylesheet', 'font', 'image'].includes(request.resourceType)) return request.resourceType;
  return `other:${route}`;
}

/** The length of the longest array within the first three levels of a JSON value: the row count of a list read. */
export function jsonRows(value: unknown, depth = 0): number | null {
  if (Array.isArray(value)) return value.length;
  if (depth >= 3 || value === null || typeof value !== 'object') return null;
  let longest: number | null = null;
  for (const child of Object.values(value)) {
    const rows = jsonRows(child, depth + 1);
    if (rows !== null && (longest === null || rows > longest)) longest = rows;
  }
  return longest;
}

/** The clock read of `lib/time-tracking/state-client.ts`, the start page's and the active jobs' state. */
export const CLOCK_READ_SHAPE = 'api:/api/time-tracking-state';

// An elapsed-minutes value with a fraction: the clock read sends unrounded floats.
const FRACTIONAL_MINUTES = /("\w*[mM]inutes":-?\d+)\.\d+(?:[eE][-+]?\d+)?/g;
// The fraction of a second in a value that is a whole timestamp: Postgres drops its trailing zeros.
const SECOND_FRACTION = /(":"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2})\.\d+(?=(?:Z|[+-]\d{2}(?::?\d{2})?)")/g;

/**
 * The decoded bytes the lab counts for a clock read's body. Two of its parts
 * change length with the moment a step ran, not with what the app sends: the
 * elapsed minutes are unrounded floats (two clock-out reads of one build
 * differed by 72 bytes), and a timestamp's fraction of a second loses its
 * trailing zeros (a clock-in differed by 8). The minutes count by whole
 * minutes and a timestamp counts without its fraction; every other byte counts
 * as sent.
 */
export function clockReadBytes(body: string): number {
  return new TextEncoder().encode(body.replace(FRACTIONAL_MINUTES, '$1').replace(SECOND_FRACTION, '$1'))
    .length;
}

// A Flight row that is the name of one script file.
const SCRIPT_NAME_ROW = /^[0-9a-f]+:"(?:\/_next\/)?static\/chunks\/[^"\n]+\.js"\n/gm;
// The list of script files in the row that imports a client component: references to name rows, and for a
// merged file the ids of the modules it holds. Anything else in the list keeps the whole row as sent.
const IMPORTED_FILES = /^([0-9a-f]+:I\[[^,\n]+,\[)(?:"\$[0-9a-f]+"|[\d[\],])*(\],"[^"\n]*"(?:,1)?\])$/gm;
// A script element React renders for a page's own files.
const SCRIPT_ELEMENT =
  /\["\$","script","script-\d+",\{"src":"\/_next\/static\/chunks\/[^"\n]+\.js"[^}\n]*\}\],?/g;
// A script tag or a script preload of the document itself.
const SCRIPT_TAG =
  /<(?:script|link)\b[^<>]*\b(?:src|href)="\/_next\/static\/chunks\/[^"<>]+\.js"[^<>]*>(?:<\/script>)?/g;
// One piece of the Flight payload a document carries as an inline script.
const INLINE_FLIGHT = /self\.__next_f\.push\(\[1,("(?:[^"\\\n]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*")\]\)/g;

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function withoutScriptNames(flight: string): string {
  return flight.replace(SCRIPT_NAME_ROW, '').replace(IMPORTED_FILES, '$1$2').replace(SCRIPT_ELEMENT, '');
}

/** The answers that carry the page's script file names and are judged by their size; a prefetch never is. */
export function namesScriptFiles(shape: string): boolean {
  return /^(?:document|route|action):/.test(shape);
}

/**
 * The bytes of a page or action answer that say which script files the page
 * loads: each file's name and, for each client component, the list of the
 * files it needs. The bundler splits the same code into one file more or
 * fewer, and one more file that 19 components list cost 157 bytes, more than
 * the room some answers have left. A list goes out whole, because the module
 * ids of a merged file move with the same split. A component's own id and name
 * count as sent, and so does every row this cannot read, such as a cut one.
 */
export function scriptNameBytes(body: string): number {
  if (!body.startsWith('<')) return byteLength(body) - byteLength(withoutScriptNames(body));
  // A document carries its Flight payload escaped, in pieces that may end inside a row.
  const flight = [...body.matchAll(INLINE_FLIGHT)]
    .map(([, piece = '""']) => String(JSON.parse(piece)))
    .join('');
  const escaped = (text: string): number => byteLength(JSON.stringify(text));
  const tags = [...body.matchAll(SCRIPT_TAG)].reduce((bytes, [tag]) => bytes + byteLength(tag), 0);
  return tags + escaped(flight) - escaped(withoutScriptNames(flight));
}

/**
 * One read whose body arrived, in the order the reads started, keyed by its
 * request and its body together, so neither is kept. `joinCatchUp` marks a
 * read that only a Realtime join catch-up asked for (lib/realtime/read-cause.ts).
 */
export type ArrivedRead = { shape: string; readDigest: string; joinCatchUp: boolean };

/**
 * The shapes a step read more than once with the same request and the same
 * body. The repeat brought nothing new: a live view read again for an event
 * its own read already covered (lab.office.visit-move). A join catch-up may
 * repeat an answer: it covers writes between the server render and database
 * readiness, which no event reports. Each entry names the shape and how often
 * the same answer came.
 */
export function duplicateReads(reads: readonly ArrivedRead[]): string[] {
  const seen = new Map<string, { shape: string; times: number }>();
  for (const read of reads) {
    const key = `${read.shape}\0${read.readDigest}`;
    const current = seen.get(key);
    if (!current) seen.set(key, { shape: read.shape, times: 1 });
    else if (!read.joinCatchUp) current.times += 1;
  }
  return [...seen.values()]
    .filter((read) => read.times > 1)
    .map((read) => `${read.shape} came ${read.times} times with the same answer`)
    .sort();
}
