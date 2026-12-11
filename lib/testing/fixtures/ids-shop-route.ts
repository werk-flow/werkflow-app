// „Im Shop bestellen“'s route handler (werk-flow/werkflow-planning#904, design
// section 2 on #736), driven as the browser posts to it, over the in-memory
// action world and the local IDS stand-in shop. Only a same-origin form post of
// Admin or Büro opens a shop; a foreign organization's target, a cancelled one
// and a supplier that is no longer the connection's are refused by the one
// database call, whose checks this file answers as
// supabase/tests/inventory_ids_shop_openings.sql proves them. The launch page
// carries exactly the login fields the wholesaler's entry names, the password
// only where WerkFlow fills it in, every value escaped, under its own policy,
// and the return address comes from NEXT_PUBLIC_SITE_URL, never from Host. No
// log call carries the password, the customer number, the token or the address.
// Made-up wholesalers, logins and a key generated per run only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spyOn } from 'bun:test';

import { startIdsStandIn } from '@/lib/testing/ids-stand-in';
import {
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';

const logged: string[] = [];
for (const method of ['error', 'warn', 'log', 'info', 'debug'] as const) {
  spyOn(console, method).mockImplementation((...parts: unknown[]) => {
    logged.push(
      parts
        .map((part) => (part instanceof Error ? `${part.message} ${part.stack}` : JSON.stringify(part)))
        .join(' '),
    );
  });
}

const SITE = 'https://app.example.test';
const standIn = await startIdsStandIn();
process.env.IDS_STAND_IN_URL = standIn.url;
process.env.NEXT_PUBLIC_SITE_URL = SITE;
process.env.EMAIL_OTP_HASH_SECRET = 'fixture-only-rate-limit-secret';
process.env.WHOLESALER_ACCESS_KEY = `1:${randomBytes(32).toString('base64')}`;

const SUPPLIER_NORD = '90400000-0000-4000-8000-000000000030';
const SUPPLIER_WEST = '90400000-0000-4000-8000-000000000031';
const SUPPLIER_OTHER = '90400000-0000-4000-8000-000000000032';
const OWN_JOB = '90400000-0000-4000-8000-000000000060';
const CANCELLED_JOB = '90400000-0000-4000-8000-000000000061';
const FOREIGN_JOB = '90400000-0000-4000-8000-000000000062';
// Characters an attribute must never carry raw; all within the 50 IDS allows.
const PASSWORD = `Pa"ss<w>o'r&d\`-Nordrohr`;
const CUSTOMER_NUMBER = '40711"><script>x</script>';
const USER_NAME = 'sonnenberg&buero';

const world = installActionWorld({
  inventory_supplier_connections: [],
  jobs: [
    { id: OWN_JOB, organization_id: ORGANIZATION_A, execution_state: 'open' },
    { id: CANCELLED_JOB, organization_id: ORGANIZATION_A, execution_state: 'cancelled' },
    { id: FOREIGN_JOB, organization_id: ORGANIZATION_B, execution_state: 'open' },
  ],
  inventory_ids_baskets: [],
});

const { sealSecret } = await import('@/lib/wholesaler-access/secret-box');
const sealedPassword = (supplierId: string) => {
  const sealed = sealSecret(PASSWORD, { organizationId: ORGANIZATION_A, supplierId, field: 'password' });
  if (!sealed.ok) throw new Error('fixture key does not seal');
  return sealed.sealed;
};
const nordPassword = sealedPassword(SUPPLIER_NORD);
const connection = (key: string, supplierId: string, password: typeof nordPassword | null) => ({
  id: crypto.randomUUID(),
  organization_id: ORGANIZATION_A,
  wholesaler_key: key,
  supplier_id: supplierId,
  user_name: USER_NAME,
  customer_number: CUSTOMER_NUMBER,
  password_ciphertext: password?.ciphertext ?? null,
  password_key_version: password?.keyVersion ?? null,
  client_secret_ciphertext: null,
  client_secret_key_version: null,
});

tableRows(world, 'inventory_supplier_connections').push(
  connection('nordrohr', SUPPLIER_NORD, nordPassword),
  connection('westrohr', SUPPLIER_WEST, null),
);

let limiter: { data: unknown; error: { code: string; message: string } | null } = { data: true, error: null };
let beforeOpen: (() => void) | null = null;
const refusal = (message: string) => ({ data: null, error: { code: 'P0001', message } });
// open_ids_basket's checks, answered from the world's rows (the SQL file proves the function).
world.rpc = ({ name, args }) => {
  if (name === 'consume_rate_limit') return limiter;
  if (name !== 'open_ids_basket') throw new Error(`unexpected call ${name}`);
  beforeOpen?.();
  const connectionRow = tableRows(world, 'inventory_supplier_connections').find(
    (row) => row.organization_id === args.p_organization_id && row.wholesaler_key === args.p_wholesaler_key,
  );
  if (!connectionRow) return refusal('not_connected');
  if (connectionRow.supplier_id !== args.p_supplier_id) return refusal('supplier_changed');
  const job = tableRows(world, 'jobs').find(
    (row) => row.id === args.p_job_id && row.organization_id === args.p_organization_id,
  );
  if (!job) return refusal('job_not_found');
  if (job.execution_state === 'cancelled') return refusal('work_cancelled');
  const id = crypto.randomUUID();
  tableRows(world, 'inventory_ids_baskets').push({ id, ...args });
  return { data: id, error: null };
};

const { GET, OPTIONS, POST } = await import('@/app/api/ids/shop/route');
const { hashHookToken } = await import('@/lib/ids/hook-token');

type Post = { form?: Record<string, string>; headers?: Record<string, string> };
const browserHeaders = {
  'content-type': 'application/x-www-form-urlencoded',
  'sec-fetch-site': 'same-origin',
  origin: SITE,
};
async function post({ form = {}, headers = browserHeaders }: Post = {}) {
  const body = new URLSearchParams({
    wholesalerKey: 'nordrohr',
    targetKind: 'job',
    targetId: OWN_JOB,
    ...form,
  });
  const response = await POST(new Request(`${SITE}/api/ids/shop`, { method: 'POST', headers, body }));
  return { status: response.status, headers: response.headers, body: await response.text() };
}
const openings = () => world.rpcCalls.filter((call) => call.name === 'open_ids_basket');
const limiterCalls = () => world.rpcCalls.filter((call) => call.name === 'consume_rate_limit');
/** The hidden fields of the launch page's form, decoded as a browser reads them. */
function hiddenFields(html: string): Map<string, string> {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
  const decode = (value: string) =>
    value.replace(/&(amp|lt|gt|quot|#39);/g, (match, name: string) => entities[name] ?? match);
  return new Map(
    [...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map((match) => [
      decode(match[1] ?? ''),
      decode(match[2] ?? ''),
    ]),
  );
}
function assertRefusedPage(
  answer: { status: number; body: string; headers: Headers },
  status: number,
  text: RegExp,
) {
  assert.equal(answer.status, status, answer.body);
  assert.match(answer.body, text);
  assert.doesNotMatch(answer.body, /<form|<script|hookurl/);
  assert.equal(answer.headers.get('cache-control'), 'no-store');
  assert.equal(
    answer.headers.get('content-security-policy'),
    "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
}

// Another method gets the fixed refusal under the page's own headers.
for (const handler of [GET, OPTIONS]) {
  const answer = await handler();
  assertRefusedPage(
    { status: answer.status, body: await answer.text(), headers: answer.headers },
    405,
    /nur aus WerkFlow heraus/,
  );
  assert.equal(answer.headers.get('x-content-type-options'), 'nosniff');
}

// A cross-site, missing-origin, foreign-origin or JSON post opens nothing, before any session or database step.
signInAs(world, 'buero');
for (const headers of [
  { ...browserHeaders, 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' },
  { ...browserHeaders, 'sec-fetch-site': 'same-site', origin: 'https://shop.app.example.test' },
  { 'content-type': browserHeaders['content-type'], 'sec-fetch-site': 'same-origin' },
  { 'content-type': browserHeaders['content-type'], origin: SITE },
  { ...browserHeaders, origin: 'https://evil.example' },
  { ...browserHeaders, 'content-type': 'application/json' },
  { ...browserHeaders, 'content-type': 'text/plain' },
]) {
  world.adminClientRequests = 0;
  world.rpcCalls.length = 0;
  assertRefusedPage(await post({ headers }), 403, /nur aus WerkFlow heraus/);
  assert.equal(world.adminClientRequests, 0, `reached the database: ${JSON.stringify(headers)}`);
}

// Signed out, and an employee: refused before the limiter, the login or any row.
signInAs(world, null);
world.callerId = null;
world.adminClientRequests = 0;
assertRefusedPage(await post(), 401, /nicht mehr angemeldet/);
// A caller with no current membership is no Admin or Büro either.
signInAs(world, null);
assertRefusedPage(await post(), 403, /nur Admin und Büro/);
signInAs(world, 'employee');
assertRefusedPage(await post(), 403, /nur Admin und Büro/);
assert.equal(world.adminClientRequests, 0, 'an employee reached the database');

// Fields that are not „Im Shop bestellen“'s: refused before the limiter. So
// is a body past the limit that declares no length: the read stops there.
signInAs(world, 'buero');
world.rpcCalls.length = 0;
for (const form of [
  { targetId: 'not-a-uuid' },
  { targetKind: 'customer' },
  { wholesalerKey: 'Nordrohr!' },
  { wholesalerKey: '' },
  { padding: 'x'.repeat(5000) },
]) {
  assertRefusedPage(await post({ form }), 400, /unvollständig/);
}
assert.equal(world.rpcCalls.length, 0);

// The limiter refuses, and a limiter that cannot decide refuses too; no login opens.
limiter = { data: false, error: null };
assertRefusedPage(await post(), 429, /sehr oft/);
limiter = { data: null, error: { code: '08006', message: 'connection failure' } };
assertRefusedPage(await post(), 503, /gerade nicht geöffnet/);
assert.equal(openings().length, 0);
limiter = { data: true, error: null };

// A foreign organization's target, a cancelled one, and a supplier that moved meanwhile: refused, no row, no page.
world.rpcCalls.length = 0;
assertRefusedPage(await post({ form: { targetId: FOREIGN_JOB } }), 404, /gibt es nicht mehr/);
assert.equal(openings()[0]?.args.p_organization_id, ORGANIZATION_A, 'the opening named another organization');
assertRefusedPage(await post({ form: { targetId: CANCELLED_JOB } }), 409, /abgebrochen/);
beforeOpen = () => {
  const row = tableRows(world, 'inventory_supplier_connections')[0];
  if (row) row.supplier_id = SUPPLIER_OTHER;
};
assertRefusedPage(await post(), 409, /kein Zugang eingerichtet/);
beforeOpen = null;
const nordRow = tableRows(world, 'inventory_supplier_connections')[0];
if (nordRow) nordRow.supplier_id = SUPPLIER_NORD;
assert.equal(tableRows(world, 'inventory_ids_baskets').length, 0);
// A wholesaler without a stored login, or one this deployment does not offer.
assertRefusedPage(await post({ form: { wholesalerKey: 'suedrohr' } }), 409, /kein Zugang eingerichtet/);

// Büro opens Nordrohr's shop: the page posts exactly its login fields, the password included, escaped.
world.rpcCalls.length = 0;
const opened = await post({
  headers: { ...browserHeaders, host: 'evil.example', 'x-forwarded-host': 'evil.example' },
});
assert.equal(opened.status, 200, opened.body);
const fields = hiddenFields(opened.body);
assert.deepEqual([...fields.keys()], ['action', 'version', 'hookurl', 'kndnr', 'name_kunde', 'pw_kunde']);
assert.equal(fields.get('action'), 'WKE');
assert.equal(fields.get('version'), '2.5');
assert.equal(fields.get('kndnr'), CUSTOMER_NUMBER);
assert.equal(fields.get('name_kunde'), USER_NAME);
assert.equal(fields.get('pw_kunde'), PASSWORD);
for (const raw of [PASSWORD, CUSTOMER_NUMBER, USER_NAME, '<script>x'])
  assert.ok(!opened.body.includes(raw), `the page carries ${raw} unescaped`);
assert.match(opened.body, new RegExp(`action="${standIn.url.replaceAll('.', '\\.')}"`));
assert.match(opened.body, /<noscript><button type="submit">Weiter zum Shop<\/button><\/noscript>/);
// The return address is this deployment's own, whatever Host says, and its token's hash is what the row keeps.
const returnAddress = fields.get('hookurl') ?? '';
const token = returnAddress.slice(`${SITE}/api/ids/warenkorb/`.length);
assert.ok(returnAddress.startsWith(`${SITE}/api/ids/warenkorb/`), returnAddress);
assert.match(token, /^[A-Za-z0-9_-]{43}$/);
const [opening, ...moreOpenings] = openings();
assert.equal(moreOpenings.length, 0);
assert.deepEqual(opening?.args, {
  p_organization_id: ORGANIZATION_A,
  p_actor_id: opening?.args.p_actor_id,
  p_wholesaler_key: 'nordrohr',
  p_supplier_id: SUPPLIER_NORD,
  p_job_id: OWN_JOB,
  p_project_id: null,
  p_location_id: null,
  p_token_hash: hashHookToken(token),
});
assert.equal(limiterCalls()[0]?.args.p_action, 'ids_shop_open');
// Its own policy and headers, never cached.
const scriptHash = /script-src 'sha256-([A-Za-z0-9+/=]+)'/.exec(
  opened.headers.get('content-security-policy') ?? '',
)?.[1];
assert.equal(
  opened.headers.get('content-security-policy'),
  `default-src 'none'; script-src 'sha256-${scriptHash}'; form-action ${new URL(standIn.url).origin}; base-uri 'none'; frame-ancestors 'none'`,
);
const script = /<script>([^<]*)<\/script>/.exec(opened.body)?.[1] ?? '';
assert.equal(new Bun.CryptoHasher('sha256').update(script).digest('base64'), scriptHash);
const launchHeaders: ReadonlyArray<readonly [string, string]> = [
  ['cache-control', 'no-store'],
  ['referrer-policy', 'no-referrer'],
  ['x-content-type-options', 'nosniff'],
  ['x-frame-options', 'DENY'],
  ['content-type', 'text/html; charset=utf-8'],
];
for (const [header, value] of launchHeaders) assert.equal(opened.headers.get(header), value, header);

// The stand-in shop receives the form as the page posts it, and returns to the address it got.
const shopForm = new FormData();
for (const [name, value] of fields) shopForm.append(name, value);
const shop = await fetch(standIn.url, { method: 'POST', body: shopForm });
const shopPage = await shop.text();
assert.match(
  shopPage,
  /Angekommene Anmeldefelder: <span id="login-fields">kndnr, name_kunde, pw_kunde<\/span>/,
);
assert.ok(shopPage.includes(`action="${returnAddress}"`), 'the shop returns elsewhere');
assert.ok(!shopPage.includes(PASSWORD) && !JSON.stringify(standIn.visits).includes(PASSWORD));

// Westrohr's shop asks for the password itself: no password, and only the user name it asks for.
// A password left from before, sealed so it does not open there, is never opened and stops nothing.
Object.assign(
  tableRows(world, 'inventory_supplier_connections').find((row) => row.wholesaler_key === 'westrohr') ?? {},
  { password_ciphertext: nordPassword.ciphertext, password_key_version: nordPassword.keyVersion },
);
const westrohr = await post({ form: { wholesalerKey: 'westrohr' } });
assert.equal(westrohr.status, 200, westrohr.body);
assert.deepEqual([...hiddenFields(westrohr.body).keys()], ['action', 'version', 'hookurl', 'name_kunde']);

// A password the entry fills in but no row holds, and a login longer than IDS allows: refused, no row.
const rowsBefore = tableRows(world, 'inventory_ids_baskets').length;
Object.assign(nordRow ?? {}, { password_ciphertext: null, password_key_version: null });
assertRefusedPage(await post(), 409, /kein Passwort gespeichert/);
Object.assign(nordRow ?? {}, {
  password_ciphertext: nordPassword.ciphertext,
  password_key_version: nordPassword.keyVersion,
  user_name: 'x'.repeat(51),
});
assertRefusedPage(await post(), 409, /50 Zeichen/);
assert.equal(tableRows(world, 'inventory_ids_baskets').length, rowsBefore);
Object.assign(nordRow ?? {}, { user_name: USER_NAME });

// Without a usable site address no return address is made up from the request.
delete process.env.NEXT_PUBLIC_SITE_URL;
assertRefusedPage(await post(), 503, /gerade nicht geöffnet/);
process.env.NEXT_PUBLIC_SITE_URL = 'ftp://app.example.test';
assertRefusedPage(await post(), 503, /gerade nicht geöffnet/);
process.env.NEXT_PUBLIC_SITE_URL = `${SITE}/${'x'.repeat(200)}`;
assert.equal((await post()).status, 200, 'a site address with a path still gives its origin');
process.env.NEXT_PUBLIC_SITE_URL = `https://${'a'.repeat(200)}.example.test`;
assertRefusedPage(await post(), 503, /gerade nicht geöffnet/);
process.env.NEXT_PUBLIC_SITE_URL = SITE;
assert.equal(tableRows(world, 'inventory_ids_baskets').length, rowsBefore + 1);

// An unexpected database failure answers its page, and no log call carries a login value, token or address.
world.rpc = ({ name }) =>
  name === 'consume_rate_limit'
    ? { data: true, error: null }
    : { data: null, error: { code: 'XX000', message: `failed for ${PASSWORD} ${returnAddress}` } };
assertRefusedPage(await post(), 503, /gerade nicht geöffnet/);
assert.ok(logged.length > 0, 'no failure was logged');
const log = logged.join('\n');
for (const secret of [
  PASSWORD,
  CUSTOMER_NUMBER,
  USER_NAME,
  token,
  returnAddress,
  hashHookToken(token),
  'warenkorb/',
])
  assert.ok(!log.includes(secret), `a log call carries ${secret}`);

await standIn.close();
