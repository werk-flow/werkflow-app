// check:changed scans app/**/route.{ts,tsx,js,jsx,mjs}
import { describe, expect, test } from 'bun:test';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { temporaryDirectory } from '../testing/temporary-directory';

// Tier 2 inventory for route handlers (SI-001, SI-007, SI-013). A route handler
// gets no framework authentication or CSRF check, so every one that exists
// must be listed here with the mechanism that authorizes it, and the handler
// module must call that mechanism: a call expression in the parsed module,
// never a mention in a comment, a string or an import. A second test fails
// when a response body or a redirect URL carries the `message` or `details`
// of an error, directly or through a variable derived from one.

const repositoryRoot = resolve(import.meta.dir, '../..');

const reviewedHandlers: Record<string, { authorization: string; mustCall: readonly string[] }> = {
  'app/api/customer-page/route.ts': {
    authorization:
      'verified cookie identity, current manager role and active organization equality before the bounded shared customer reader; validated query and private no-store responses',
    mustCall: ['authenticateAndAuthorize', 'withReadRequest', 'customerPageInputSchema', 'readCustomerPage'],
  },
  'app/api/automationen/[caseId]/pdf/route.ts': {
    authorization:
      'active membership from the verified session, Admin or Büro of a released organization, its own sent case only. Each original needs document access. Private no-store.',
    mustCall: ['withReadRequest', 'resolveActionContext', 'readOfficeCase', 'readCaseOriginal'],
  },
  'app/api/musterangebot/route.ts': {
    authorization:
      'verified cookie identity and the active organization from the current memberships; Admin or Büro only, an employee and a signed-out caller get no bytes; renders a fixed sample with the organization name and no stored record; private no-store responses',
    mustCall: ['resolveActionContext', 'getCachedMemberships', 'renderBusinessDocument'],
  },
  'app/api/angebote/vorschau/route.ts': {
    authorization:
      "verified cookie identity and the active organization; Admin or Büro only, an employee and a signed-out caller get no PDF; reads only a draft offer of the caller's organization, renders it as sending would and stores nothing; private no-store responses",
    mustCall: ['withReadRequest', 'resolveManagerContext', 'readOffer', 'renderOfferPdf'],
  },
  'app/api/rechnungen/vorschau/route.ts': {
    authorization:
      "verified cookie identity and the active organization; Admin or Büro only, an employee and a signed-out caller get no PDF; reads only a draft of the caller's organization, renders it marked „Entwurf“ without e-invoice XML and stores nothing; private no-store responses",
    mustCall: ['withReadRequest', 'resolveManagerContext', 'readInvoice', 'renderInvoicePdf'],
  },
  'app/api/musterrechnung/route.ts': {
    authorization:
      'verified cookie identity and the active organization from the current memberships; Admin or Büro only, an employee and a signed-out caller get no PDF; builds a fixed sample with the organization profile and letterhead and no stored record, sends the ZUGFeRD PDF only when the EN 16931 rules pass its XML; private no-store responses',
    mustCall: [
      'withReadRequest',
      'resolveActionContext',
      'getCachedMemberships',
      'readCompanyProfile',
      'readOfferLetterhead',
      'checkEn16931',
      'renderEInvoicePdf',
    ],
  },
  'app/api/buchhaltung/route.ts': {
    authorization:
      'verified cookie identity, the active organization and the Admin or Büro role before any read; the query names only the batch, the organization comes from the membership; the database function rechecks the actor and reads the batch inside that organization; it writes nothing; private no-store responses, a refusal carries only fixed codes, field names and row numbers',
    mustCall: ['resolveManagerContext', 'readAccountingExportFiles'],
  },
  'app/api/eingangsrechnungen/route.ts': {
    authorization:
      "same-origin JSON guard; verified cookie identity, the active organization and the Admin or Büro role before any read; the document read inside the caller's organization, a protected personnel file by its own rule; the body names only the document and the retry key, every value comes from the stored bytes; the database function rechecks the actor, the document and its file; private no-store responses carry only fixed codes and field names",
    mustCall: [
      'verifySameOriginJsonRequest',
      'getAuthorizedDocumentContext',
      'requireManager',
      'receiveSupplierInvoice',
    ],
  },
  'app/api/time-tracking-state/route.ts': {
    authorization:
      'verified cookie identity and matching active organization before delegating to existing self-clock and membership-checked active-job readers; validated kind/UUID, private no-store responses',
    mustCall: [
      'authenticateAndAuthorize',
      'getCurrentClockState',
      'getActiveJobIdsForOrg',
      'withReadRequest',
    ],
  },
  'app/api/calendar-window/route.ts': {
    authorization:
      'delegates to getCalendarWindow: verified cookie identity, active organization equality, bounded paired ranges, and constituent role permissions; every response is private and no-store',
    mustCall: ['getCalendarWindow'],
  },
  'app/api/calendar-board/route.ts': {
    authorization:
      'delegates to getCalendarBoardContext: verified cookie identity, active organization equality, a bounded date window, manager-only rows with the employee reduced to their own record; every response is private and no-store',
    mustCall: ['getCalendarBoardContext'],
  },
  'app/api/attention-counts/route.ts': {
    authorization:
      'delegates to getAttentionCounts, which authenticates the cookie session, resolves the active organization, and checks membership',
    mustCall: ['getAttentionCounts'],
  },
  'app/api/ki/threads/[threadId]/stop/route.ts': {
    authorization:
      'same-origin JSON guard; verified cookie identity and current membership of the organization the body names; the thread author check in the database function, which stops only an answer still being written; private no-store responses',
    mustCall: ['verifySameOriginJsonRequest', 'resolveActionContextFor', 'stopAiTurn'],
  },
  'app/api/ki/threads/[threadId]/turns/route.ts': {
    authorization:
      'same-origin JSON guard; verified cookie identity and current membership of the organization the body names; the release gate, the per-person turn limits, the thread author check and the budget reservation in the database functions before any model step; private no-store responses',
    mustCall: ['verifySameOriginJsonRequest', 'resolveActionContextFor', 'startAiTurn'],
  },
  'app/api/inventar/warenkoerbe/[basketId]/nachschlagen/route.ts': {
    authorization:
      "same-origin JSON guard; verified cookie identity, the active organization and the Admin or Büro role before any read; the basket read inside the caller's organization, empfangen only, and the article numbers from its stored lines, never from the body; the supplier's stored login opened for this request only; private no-store responses carrying only a code",
    mustCall: ['verifySameOriginJsonRequest', 'resolveManagerContext', 'lookUpBasketArticles'],
  },
  'app/api/redeem-invite/route.ts': {
    authorization:
      'same-origin JSON guard before any cookie is written; getUser() on the caller session, where a check that cannot complete answers 503; the redemption limit; the RPC binds the invite to that user',
    mustCall: [
      'verifySameOriginJsonRequest',
      'isUuid',
      'createSupabaseServerClient',
      'isRejectedIdentity',
      'consumeRateLimit',
    ],
  },
  'app/api/field-sync/v1/operations/route.ts': {
    authorization:
      'verified identity from an Authorization bearer token or, after the same-origin JSON guard, the cookie session; an identity check that cannot complete answers retry; the active organization and role from the current memberships, selected by the X-WerkFlow-Organization hint only among them, an operation naming another organization refused, the session it expects must belong to the caller, and transition_time_activity reauthorizes and applies the closed-period and offline-window rules; validated bounded batch, private no-store responses',
    mustCall: ['resolveFieldSyncContext', 'fieldSyncBatchSchema', 'runFieldSyncOperations'],
  },
  'app/api/field-sync/v1/jobs/[jobId]/route.ts': {
    authorization:
      "verified bearer identity or same-origin JSON cookie session; current operational membership selects organization and role; readFieldWorkPack checks the caller's assignment and projects only field data, with own time and material bookings; known assignment refusals remain forbidden during the read; bounded lists report overflow; private no-store responses and ETag checks after authorization",
    mustCall: ['resolveFieldSyncContext', 'readFieldWorkPack', 'fieldWorkPackSchema', 'withReadRequest'],
  },
  'app/api/field-sync/v1/jobs/[jobId]/artifacts/[artifactId]/route.ts': {
    authorization:
      'Verified bearer or same-origin JSON cookie session and current membership. A requested organization other than the selected one is refused. Every role needs the job assignment. Only the current customer-facing revision and shared attachment names and kinds leave the server. Private, no-store.',
    mustCall: ['resolveFieldSyncContext', 'readFieldArtifact', 'fieldArtifactSchema', 'withReadRequest'],
  },
  'app/api/field-sync/v1/jobs/[jobId]/documents/route.ts': {
    authorization:
      "verified bearer identity or same-origin JSON cookie session; current operational membership selects organization and role; the job document reader requires the caller's assignment for every role and signs only the bounded field work pack list; private no-store responses without an ETag",
    mustCall: [
      'resolveFieldSyncContext',
      'readFieldJobDocumentDownloads',
      'fieldJobDocumentsSchema',
      'withReadRequest',
    ],
  },
  'app/api/field-sync/v1/material/recent/route.ts': {
    authorization:
      "verified bearer identity or same-origin JSON cookie session; current operational membership selects organization and role; a foreign organization hint is refused; recent articles come from only the caller's takes and uses in that organization; the picker projection excludes prices and costs and limits office details by role; private no-store and ETag checks after authorization",
    mustCall: [
      'resolveFieldSyncContext',
      'readFieldMaterialRecent',
      'materialRecentSchema',
      'withReadRequest',
    ],
  },
  'app/api/field-sync/v1/material/search/route.ts': {
    authorization:
      'verified bearer identity or same-origin JSON cookie session; current operational membership selects organization and role; a foreign organization hint is refused; validated query and cursor page through active catalog articles scoped to the organization; the picker projection excludes prices and costs and limits office details by role; private no-store and ETag checks after authorization',
    mustCall: [
      'resolveFieldSyncContext',
      'materialSearchQuerySchema',
      'readFieldMaterialSearch',
      'materialSearchSchema',
      'withReadRequest',
    ],
  },
  'app/api/field-sync/v1/clock/route.ts': {
    authorization:
      "verified bearer identity or same-origin JSON cookie session; an identity check that cannot complete answers retry; current operational membership selects organization and role, by the X-WerkFlow-Organization hint only among them; readOwnClock reads only the caller's own clock, also for Admin and Büro, and names no customer or project; a source that cannot be read answers retry; private no-store responses and ETag checks after authorization",
    mustCall: ['resolveFieldSyncContext', 'readOwnClock', 'ownClockSchema', 'withReadRequest'],
  },
  'app/api/field-sync/v1/me/route.ts': {
    authorization:
      "verified bearer identity or same-origin JSON cookie session; an identity check that cannot complete answers retry; current operational membership selects the organization, by the X-WerkFlow-Organization hint only among them; readFieldSyncMe reads only the caller's own name and own operational memberships, no email and no other member; a source that cannot be read answers retry; private no-store responses and ETag checks after authorization",
    mustCall: ['resolveFieldSyncContext', 'readFieldSyncMe', 'fieldSyncMeSchema', 'withReadRequest'],
  },
  'app/api/field-sync/v1/time/route.ts': {
    authorization:
      "verified bearer identity or same-origin JSON cookie session; an identity check that cannot complete answers retry; current operational membership selects organization and role, by the X-WerkFlow-Organization hint only among them; readOwnTime reads only the caller's own entries and Zeitkonto, also for Admin and Büro; a Berlin date range over its bound is invalid; a source that cannot be read answers retry; private no-store responses and ETag checks after authorization",
    mustCall: [
      'resolveFieldSyncContext',
      'ownTimeRangeSchema',
      'readOwnTime',
      'ownTimeSchema',
      'withReadRequest',
    ],
  },
  'app/api/field-sync/v1/today/route.ts': {
    authorization:
      "verified identity from an Authorization bearer token or, after the same-origin JSON guard, the cookie session; an identity check that cannot complete answers retry; the active organization from the current memberships, selected by the X-WerkFlow-Organization hint only among them, an organization hint naming another refused; reads only the caller's own scheduled visits on the Berlin day of jobs the caller is assigned to, with named field columns, every read scoped to that organization; private no-store responses",
    mustCall: ['resolveFieldSyncContext', 'readFieldSyncToday'],
  },
  'app/api/field-sync/v1/uploads/route.ts': {
    authorization:
      "verified identity from an Authorization bearer token or, after the same-origin JSON guard, the cookie session; an identity check that cannot complete answers retry; the active organization and role from the current memberships, selected by the X-WerkFlow-Organization hint only among them; the shared upload core checks the job in that organization and a field worker's assignment; a document id registered or staged by another person gets no ticket; the key comes from the organization, the id and the caller, never from input; validated body with image content types, private no-store responses",
    mustCall: ['resolveFieldSyncContext', 'jobPhotoUploadTicketRequestSchema', 'reserveJobPhotoUpload'],
  },
  'app/api/field-sync/v1/uploads/discard-signature/route.ts': {
    authorization:
      "Verified bearer or same-origin JSON cookie session and current membership. Checks access to the reservation's job. Only the caller's unused phone signature in this organization can be discarded. A repeat requires that caller's deletion event. Private no-store responses.",
    mustCall: ['resolveFieldSyncContext', 'discardSignatureRequestSchema', 'discardPhoneSignature'],
  },
  'app/api/field-sync/v1/uploads/[documentId]/route.ts': {
    authorization:
      "verified bearer identity or same-origin JSON cookie session; current operational membership selects the organization; reads only the caller's own upload of the id, from storage under the caller's key and the upload's audit event in that organization; another person's registered or staged id answers forbidden; private no-store responses",
    mustCall: ['resolveFieldSyncContext', 'readJobPhotoUploadState', 'uploadStateSchema', 'withReadRequest'],
  },
  'app/sw.js/route.ts': {
    authorization:
      'unauthenticated by design: serves the service worker script the build composed, the same bytes for everyone; reads no request, cookie or session, writes nothing, and proxy.ts does not run on it',
    mustCall: [],
  },
  'app/api/problem-reports/v1/reports/route.ts': {
    authorization:
      'report threads send the dedicated PROBLEM_REPORT_HANDOUT_SECRET as a bearer token, compared in constant time, never a user session; without a configured secret the handler reads nothing and answers 503, a missing or wrong one 401; answers only the id and bucket of open reports with a scrubbed copy not yet handed out, no-store',
    mustCall: ['problemReportHandoutAccess', 'listWaitingProblemReports'],
  },
  'app/api/problem-reports/v1/reports/[reportId]/hand-out/route.ts': {
    authorization:
      'the hand-out secret as above before any read; the id is the only input; one database call claims the report and writes the hand-out into its history before the scrubbed copy leaves; a report without a scrubbed copy, closed or already handed out is refused with its code; never an original, an attachment, a name or another id, no-store',
    mustCall: ['problemReportHandoutAccess', 'isUuid', 'handOutProblemReport'],
  },
  'app/api/problem-reports/v1/reports/[reportId]/screenshot/route.ts': {
    authorization:
      'the hand-out secret as above before any read; only a report already handed out, and the history entry is written before the server reads the redrawn screenshot; the bytes go through the server so no storage key with the organization id leaves, no-store',
    mustCall: ['problemReportHandoutAccess', 'isUuid', 'handOutProblemReportScreenshot'],
  },
  'app/api/problem-reports/v1/reports/[reportId]/write-back/route.ts': {
    authorization:
      'the hand-out secret as above before any read; a strict body of bucket, status and answer; one triage call without an actor writes only a report already handed out, with history entries of the Agent, and signals the reporter and support; no assignee, no-store',
    mustCall: [
      'problemReportHandoutAccess',
      'isUuid',
      'problemReportWriteBackSchema',
      'writeBackProblemReport',
    ],
  },
  'app/api/stripe/webhook/route.ts': {
    authorization:
      'no session: Stripe proves itself with the Stripe-Signature header over the raw body and STRIPE_WEBHOOK_SECRET, verified before anything is parsed or stored; a missing, forged or stale signature answers 400 and records nothing; without a key accepted for this environment nothing runs and it answers 503; one database call records and claims the event id, so a replay changes nothing; the body is empty, no-store',
    mustCall: ['resolveStripeGateway', 'verifySignal', 'receiveSignal'],
  },
  'app/api/resend/webhook/route.ts': {
    authorization:
      'no session: Resend proves itself with the Svix signature over svix-id, svix-timestamp and the raw body with RESEND_WEBHOOK_SECRET, verified before anything is parsed or stored; a missing, forged, stale or altered signature answers 401 and touches nothing; without a usable secret nothing runs and it answers 503; a recorded svix-id is a replay and dispatches nothing; the owning ledger, found by the provider message id, changes its own rows before the signal is recorded; the record keeps ids, type, time and ledger only; the body is empty, no-store',
    mustCall: ['resendWebhookSecret', 'verifyResendSignature', 'receiveResendSignal'],
  },
  'app/upgrade/bestaetigt/route.ts': {
    authorization:
      "verified cookie identity; reads only the caller's own open reservation and re-reads its customer's newest subscription from Stripe, recorded as its signal would; takes nothing from the query string; redirects only to fixed paths, private no-store",
    mustCall: ['getAuthenticatedUser', 'readOpenReservation', 'readNewestSubscription', 'recordSubscription'],
  },
  'app/api/fotos/oeffnen/route.ts': {
    authorization:
      "no session: handleLinkRequest accepts same-origin JSON only, counts the client address, the link and its organization, each failing closed, and takes the organization from the row of the token's hash; the database function checks the link, its end and the release again under the case's lock; reads and sets no cookie (proxy.ts skips the path); unknown, expired and foreign tokens and an ended release get one answer; returns the business's name and phone number and, until the case is sent, the id, topic and slot of each photo stored in it, private no-store",
    mustCall: ['handleLinkRequest', 'refuseCall', 'readPhotoLinkSender'],
  },
  'app/api/fotos/code/route.ts': {
    authorization:
      'no session: handleCustomerRequest accepts same-origin JSON only and counts the client address, failing closed; the code reaches the database as a keyed hash, whose one call uses it up and stores the link derived from it under the lock of its case; a wrong, used or expired code and an ended release get one answer; reads and sets no cookie, private no-store',
    mustCall: ['handleCustomerRequest', 'redeemableCode', 'refuseCall'],
  },
  'app/api/fotos/senden/route.ts': {
    authorization:
      "no session: handleLinkRequest as for app/api/fotos/oeffnen, with the customer's fields parsed and bounded; one database call makes the Anfrage in the organization of the token's row, and a repeat makes none; reads and sets no cookie, returns nothing stored, private no-store",
    mustCall: ['handleLinkRequest', 'customerRequest', 'refuseCall'],
  },
  'app/api/fotos/foto-ticket/route.ts': {
    authorization:
      "no session: handleLinkRequest as for app/api/fotos/oeffnen, then one upload counted against the link, its case and its organization, each failing closed; signs a PUT for one staging key built from the token's row, with type and length pinned, after the database checked the link under the case's lock and queued the key for the purge; a sent case gets none; private no-store",
    mustCall: ['handleLinkRequest', 'overPhotoLimit', 'photoKeys', 'refuseCall', 'signPhotoUpload'],
  },
  'app/api/fotos/foto-fertig/route.ts': {
    authorization:
      "no session: handleLinkRequest as for app/api/fotos/oeffnen; reads only the staging key built from the token's row, so a photo id of another case finds nothing; stores what cleanJpeg leaves, without metadata, under a key only the server writes, and registers it in one database call under the case's lock; a file that is no whole JPEG is removed; returns nothing stored, private no-store",
    mustCall: ['handleLinkRequest', 'keepCleanPhoto', 'refuseCall'],
  },
  'app/api/fotos/foto-entfernen/route.ts': {
    authorization:
      "no session: handleLinkRequest as for app/api/fotos/oeffnen; one database call removes the photo only from the case of the token's row and only before it was sent, and queues its file for the purge; private no-store",
    mustCall: ['handleLinkRequest', 'refuseCall'],
  },
  'app/api/fotos/foto-pruefen/route.ts': {
    authorization:
      "no session: handleLinkRequest as for app/api/fotos/oeffnen; checks a photo only when the case of the token's row holds it and it had no check, after the organization's daily limit, failing closed, and a reservation in the ledger; the provider gets the cleaned photo and the motif, never a word of the case, and has no tools; returns whether the wanted thing is readable, never what the photo says, private no-store",
    mustCall: ['handleLinkRequest', 'checkPhoto', 'refuseCall'],
  },
  'app/api/ids/warenkorb/[token]/route.ts': {
    authorization:
      "no session: the wholesaler shop's cross-site basket post is authorized only by the one-time token in its path, checked for shape, then claimed by its SHA-256 in one database call that takes organization, user, wholesaler, supplier and target from the token's row and rechecks the opening user's role and access; a per-address limit before any read, a 2 MiB counted body, a parser that refuses any DTD; reads and sets no cookie (proxy.ts skips the path); unknown, used and expired tokens get one fixed page; logs carry fixed labels only",
    mustCall: ['isHookTokenShape', 'consumeRateLimit', 'readHookBody', 'readBasketXml', 'hashHookToken'],
  },
  'app/api/ids/shop/route.ts': {
    authorization:
      "a same-origin form post only (Sec-Fetch-Site and Origin both attest this origin), then verified cookie identity in the active organization, Admin or Büro only, and parsed fields; a per-person limit before the login is decrypted; the opening's row in one database call that rechecks role, access, the wholesaler's connection and supplier and that the target is the organization's and not cancelled; the return address from NEXT_PUBLIC_SITE_URL; the answer is a fixed page under its own policy that posts only the login fields the wholesaler's entry names to that wholesaler's listed shop address; no-store, logs carry fixed labels only",
    mustCall: [
      'verifySameOriginFormPost',
      'resolveActionContext',
      'consumeRateLimit',
      'openWholesalerLogin',
      'launchFields',
      'launchPage',
    ],
  },
  'app/api/csp-report/route.ts': {
    authorization:
      'unauthenticated by design: receives the browser reports of the enforced script policy, reads and writes nothing, bounds the body, and logs a redacted summary without script samples or query strings',
    mustCall: ['summarizeCspReport'],
  },
  'app/api/background-read/route.ts': {
    authorization:
      'closed reader registry with per-kind validated input; verified cookie identity and, for inputs that name an organization, active-organization equality before delegating to readers that keep their own membership and subject checks; private no-store responses at background priority',
    mustCall: ['authenticateAndAuthorize', 'withReadRequest', 'isBackgroundReadKind'],
  },
  'app/api/health/route.ts': {
    authorization:
      'a shared token in a header, compared in constant time (proxy.ts answers a request without it like an unknown route, the handler checks again); a per-backend limit before any dependency is asked; read-only checks that answer only a check name and ok or failed, no-store',
    mustCall: ['hasHealthCheckToken', 'consumeRateLimit', 'runAppHealthChecks'],
  },
  'app/api/problem-report-retention/route.ts': {
    authorization:
      'Vercel Cron sends the shared CRON_SECRET as a bearer token, compared in constant time; without a configured secret the handler runs nothing and answers 503, a wrong one 404; the run first scrubs each report that has no scrubbed copy, inside the organization of that report, then deletes only problem-report originals and reports whose period has passed, one database call per report, and their file rows queue the objects for the storage purge; the body holds counts only, no-store',
    mustCall: ['cronRequestAccess', 'scrubPendingProblemReports', 'runProblemReportRetention'],
  },
  'app/api/photo-case-retention/route.ts': {
    authorization:
      'Vercel Cron sends the shared CRON_SECRET as a bearer token, compared in constant time; without a configured secret the handler runs nothing and answers 503, a wrong one 404; the run deletes only photo cases and unsent photos whose period has passed, one database call per case inside its own organization, which decides again under its locks; their files wait for the storage purge; the body holds counts only, no-store',
    mustCall: ['cronRequestAccess', 'runPhotoCaseRetention'],
  },
  'app/api/storage-purge/route.ts': {
    authorization:
      'Vercel Cron sends the shared CRON_SECRET as a bearer token, compared in constant time; without a configured secret the handler runs nothing and answers 503, a wrong one 404; the purge deletes only due paths no row references, each inside its organization prefix, and the run finishes only the account deletions the database lists as unfinished; the body holds counts only, no-store',
    mustCall: ['cronRequestAccess', 'purgeDueStorageObjects', 'finishLoginDeletions'],
  },
  'app/api/werkflow-billing-reconciliation/route.ts': {
    authorization:
      'Vercel Cron sends the shared CRON_SECRET as a bearer token, compared in constant time; without a configured secret or a Stripe key accepted for this environment the handler runs nothing and answers 503, a wrong secret 404; the run reads Stripe through the gateway, resends failed billing mails and raises alarms to the configured alarm address only; the body holds counts only, no-store',
    mustCall: ['cronRequestAccess', 'resolveStripeGateway', 'reconcileWerkflowBilling'],
  },
  'app/auth/callback/route.ts': {
    authorization:
      'GET: PKCE code exchange with a same-origin return path; an invite redeems only after that exchange, a bare invite link redirects to the login page; a reset link redeems nothing, its parsed token hash goes into an httpOnly cookie scoped to the callback and the person confirms on the reset page; an Auth failure that is not a refusal answers a private 503. POST: same-origin JSON guard before setSession or before redeeming the kept reset link',
    mustCall: [
      'resolveSafeReturnPath',
      'verifySameOriginJsonRequest',
      'isUuid',
      'isRejectedSignInLink',
      'consumeRateLimit',
    ],
  },
  'app/auth/flash/route.ts': {
    authorization: 'writes only an allowlisted flash key into a short-lived cookie',
    mustCall: ['isAuthFlashKey'],
  },
  'app/auth/verify-address/route.ts': {
    authorization:
      'anonymous by design, before any session: same-origin JSON guard, then a parsed address into an httpOnly cookie scoped to /verify that only prefills the code step in this browser',
    mustCall: ['verifySameOriginJsonRequest', 'safeParse'],
  },
};

const ROUTE_FILE = /^route\.(ts|tsx|js|jsx|mjs)$/;

function listRouteHandlers(root: string): string[] {
  const found: string[] = [];
  function visit(relative: string): void {
    for (const entry of readdirSync(resolve(root, relative), { withFileTypes: true })) {
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      else if (ROUTE_FILE.test(entry.name)) found.push(path);
    }
  }
  visit('app');
  return found.sort();
}

function parse(file: string, text: string): ts.SourceFile {
  const kind = /\.(tsx|jsx)$/.test(file)
    ? ts.ScriptKind.TSX
    : /\.m?js$/.test(file)
      ? ts.ScriptKind.JS
      : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

function forEachNode(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => forEachNode(child, visit));
}

// The identifiers a callee is built from: `a.b.c(...)` gives a, b and c; `a[k](...)` gives a.
function calleeNames(expression: ts.Expression): string[] {
  if (ts.isIdentifier(expression)) return [expression.text];
  if (ts.isPropertyAccessExpression(expression)) {
    return [...calleeNames(expression.expression), expression.name.text];
  }
  if (
    ts.isElementAccessExpression(expression) ||
    ts.isCallExpression(expression) ||
    ts.isParenthesizedExpression(expression) ||
    ts.isNonNullExpression(expression)
  ) {
    return calleeNames(expression.expression);
  }
  return [];
}

/** The required authorization calls that the module does not make. */
function missingCalls(file: string, text: string, required: readonly string[]): string[] {
  const called = new Set<string>();
  forEachNode(parse(file, text), (node) => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      for (const name of calleeNames(node.expression)) called.add(name);
    }
  });
  return required.filter((name) => !called.has(name));
}

const ERROR_FIELDS = new Set(['message', 'details']);
// A boolean test on a message maps it to a fixed code; the text itself stays inside.
const BOOLEAN_TESTS = new Set(['includes', 'startsWith', 'endsWith']);

function errorFieldAccess(node: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(node) && ERROR_FIELDS.has(node.name.text)) {
    const parent = node.parent;
    const isTested =
      ts.isPropertyAccessExpression(parent) &&
      parent.expression === node &&
      BOOLEAN_TESTS.has(parent.name.text) &&
      ts.isCallExpression(parent.parent);
    return isTested ? null : node.name.text;
  }
  if (
    ts.isElementAccessExpression(node) &&
    ts.isStringLiteral(node.argumentExpression) &&
    ERROR_FIELDS.has(node.argumentExpression.text)
  ) {
    return node.argumentExpression.text;
  }
  return null;
}

function isNameOnly(identifier: ts.Identifier): boolean {
  const parent = identifier.parent;
  return (
    (ts.isPropertyAccessExpression(parent) && parent.name === identifier) ||
    (ts.isPropertyAssignment(parent) && parent.name === identifier) ||
    (ts.isVariableDeclaration(parent) && parent.name === identifier) ||
    (ts.isBindingElement(parent) && (parent.name === identifier || parent.propertyName === identifier))
  );
}

function isDetailsProperty(node: ts.Node): boolean {
  return (
    (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
    ts.isIdentifier(node.name) &&
    node.name.text === 'details'
  );
}

/** The first error field or derived variable that the subtree reads, or null. */
function leakIn(node: ts.Node, tainted: ReadonlySet<string>): string | null {
  let found: string | null = null;
  forEachNode(node, (child) => {
    if (found !== null) return;
    const field = errorFieldAccess(child);
    if (field !== null) found = `.${field}`;
    else if (isDetailsProperty(child)) found = 'details:';
    else if (ts.isIdentifier(child) && tainted.has(child.text) && !isNameOnly(child)) found = child.text;
  });
  return found;
}

/** Variables whose value derives from an error's message or details, to a fixed point. */
function taintedVariables(source: ts.SourceFile): Set<string> {
  const tainted = new Set<string>();
  let size = -1;
  while (size !== tainted.size) {
    size = tainted.size;
    forEachNode(source, (node) => {
      if (!ts.isVariableDeclaration(node)) return;
      if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          const property = element.propertyName ?? element.name;
          if (ts.isIdentifier(property) && ERROR_FIELDS.has(property.text) && ts.isIdentifier(element.name)) {
            tainted.add(element.name.text);
          }
        }
        return;
      }
      if (ts.isIdentifier(node.name) && node.initializer !== undefined && leakIn(node.initializer, tainted)) {
        tainted.add(node.name.text);
      }
    });
  }
  return tainted;
}

const RESPONSE_FACTORIES = new Set(['Response', 'NextResponse']);
const RESPONSE_METHODS = new Set(['json', 'redirect', 'rewrite']);
const URL_WRITERS = new Set(['set', 'append']);

// A response body or a redirect URL: Response/NextResponse.json|redirect|rewrite,
// new Response/NextResponse, redirect() from next/navigation, and searchParams.set/append.
function isResponseSink(node: ts.Node): node is ts.CallExpression | ts.NewExpression {
  if (ts.isNewExpression(node)) {
    return ts.isIdentifier(node.expression) && RESPONSE_FACTORIES.has(node.expression.text);
  }
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  if (ts.isIdentifier(callee)) return callee.text === 'redirect' || callee.text === 'permanentRedirect';
  if (!ts.isPropertyAccessExpression(callee)) return false;
  if (ts.isIdentifier(callee.expression) && RESPONSE_FACTORIES.has(callee.expression.text)) {
    return RESPONSE_METHODS.has(callee.name.text);
  }
  return (
    URL_WRITERS.has(callee.name.text) &&
    ts.isPropertyAccessExpression(callee.expression) &&
    callee.expression.name.text === 'searchParams'
  );
}

/** One finding per response sink that carries an error's message or details. */
function errorLeaks(file: string, text: string): string[] {
  const source = parse(file, text);
  const tainted = taintedVariables(source);
  const findings: string[] = [];
  forEachNode(source, (node) => {
    if (!isResponseSink(node)) return;
    const leak = (node.arguments ?? []).map((argument) => leakIn(argument, tainted)).find((found) => found);
    if (!leak) return;
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    findings.push(`${file}:${line + 1} returns ${leak}`);
  });
  return findings;
}

test('every route handler is reviewed and still calls its authorization mechanism', () => {
  expect(listRouteHandlers(repositoryRoot)).toEqual(Object.keys(reviewedHandlers).sort());
  for (const [file, review] of Object.entries(reviewedHandlers)) {
    const text = readFileSync(resolve(repositoryRoot, file), 'utf8');
    expect(missingCalls(file, text, review.mustCall), `${file} no longer calls`).toEqual([]);
  }
});

test('no route handler returns an error message or details in a body or a redirect URL', () => {
  const findings = listRouteHandlers(repositoryRoot).flatMap((file) =>
    errorLeaks(file, readFileSync(resolve(repositoryRoot, file), 'utf8')),
  );
  expect(findings).toEqual([]);
});

describe('planted violations', () => {
  test('a mechanism named only in a comment, a string or an import is no call', () => {
    const text = [
      "import { verifySameOriginJsonRequest, isUuid } from '@/lib/security/same-origin';",
      '// verifySameOriginJsonRequest(req) runs first',
      "const label = 'verifySameOriginJsonRequest()';",
      'export async function POST() { return isUuid(label) ? null : null; }',
    ].join('\n');
    expect(missingCalls('app/api/x/route.ts', text, ['verifySameOriginJsonRequest', 'isUuid'])).toEqual([
      'verifySameOriginJsonRequest',
    ]);
  });

  test('a message or details in a body, a redirect or a URL parameter is reported, a tested message is not', () => {
    const text = [
      'export async function GET(req) {',
      '  const { data, error } = await load();',
      '  if (error.message.includes("refused")) return NextResponse.json({ error: "refused" });',
      '  if (data) return NextResponse.json({ error: error.message });',
      '  const match = error.message.match(/x::(.+)/);',
      '  const address = match?.[1] ?? "";',
      '  if (address) return NextResponse.redirect(`/invite-error?email=${address}`);',
      '  if (data) return Response.json({ details: error.details });',
      '  const url = new URL(req.url);',
      '  url.searchParams.set("reason", error["message"]);',
      '  const { message } = error;',
      '  return new Response(message);',
      '}',
    ].join('\n');
    expect(errorLeaks('app/api/x/route.js', text)).toEqual([
      'app/api/x/route.js:4 returns .message',
      'app/api/x/route.js:7 returns address',
      'app/api/x/route.js:8 returns details:',
      'app/api/x/route.js:10 returns .message',
      'app/api/x/route.js:12 returns message',
    ]);
  });

  test('a route.js handler joins the inventory', () => {
    const root = temporaryDirectory('route-inventory-');
    for (const [folder, name] of [
      ['app/api/a', 'route.js'],
      ['app/api/b', 'route.ts'],
      ['app/c', 'page.tsx'],
    ] as const) {
      mkdirSync(join(root, folder), { recursive: true });
      writeFileSync(join(root, folder, name), '');
    }
    expect(listRouteHandlers(root)).toEqual(['app/api/a/route.js', 'app/api/b/route.ts']);
  });
});
