# Security control map

Every rule here is hard, even where only review enforces it; `AGENTS.md` virtue 3 names two exceptions.

## How to work

### Add a table

1. Copy `photo_case_rounds` (`supabase/migrations/20271222120122_ask_a_customer_for_what_is_missing.sql`): RLS enabled, full revoke, exactly the grants the code uses. Follow [the migration rule](environments.md#the-migration-rule).
2. Give the table `organization_id`, or list it as global in `supabase/tests/security_boundaries.sql`.
3. Start server-only: grant `service_role` only. A client read grant comes with its limiting policy and omits columns the server hides from that reader. A client write joins the reviewed inventory.
4. A table feeding the period calculation gets the closed-period trigger unless it holds only facts [a closed month accepts](../features/time-tracking.md#current-product-baseline). A ledger refuses UPDATE and DELETE, and `security_boundaries.sql` asserts the denial.
5. A table the UI shows live follows [add Realtime data](realtime-and-caching.md#add-realtime-data).
6. Filter every service-role query on the table by the resolved `organization_id`, or add a reviewed `tenant-scope:` comment.
7. Run step 2 of [Verify your work](#verify-your-work) and `bun run test:unit lib/conventions/tenant-scope.test.ts`.

Wrong turn: a policy checking membership but not role lets every member read managers' rows.

### Add a Server Action or route handler

1. Put the action in its domain's `'use server'` module and export only actions. A helper that needs the admin client or a trusted user id lives in a `server-only` module. A module a Bun script imports (`lib/storage/r2.ts`) skips `server-only`, which throws outside Next.
2. Parse every parameter with a schema before its first use. An id goes through `uuidSchema`.
3. Establish the caller through `lib/org/action-context.ts`: `resolveActionContext` for the active organization, `resolveActionContextFor` for an organization from a parsed argument or loaded row. Use `lib/org/self-service-context.ts` for a person's own records. Call it unconditionally and check its failure before the first admin call or write. Take user, organization and role from it.
4. Check the role with its predicate (`lib/ui/role-prechecks.ts`). Load the target in the caller's organization; check object permission and lifecycle.
5. An operation that sends mail, redeems a capability or activates billing calls `consumeRateLimit` from `lib/security/rate-limit.ts` first and checks its verdict.
6. Write. Rows that change together change in one database function call ([write related rows](code-quality.md#write-related-rows)). Return `ActionResult` with a stable code. Log a failure through `logError`.
7. A route handler gets its entry in `lib/security/route-inventory.test.ts`. A handler that sets cookies or redeems a capability from a request body calls `verifySameOriginJsonRequest` first. A GET handler redeems nothing from a query string.
8. Write the boundary test: copy `lib/testing/fixtures/join-request-boundaries.ts`, which runs the real actions on `action-boundary-world.ts`. Expect a refusal for a foreign organization's id and a lower role.
9. Run `bun run test:unit lib/security lib/conventions/server-action-input.test.ts` and the new boundary test.

Wrong turn: trusting an id because the UI offered it. Every export is a public POST endpoint.

### Add a privileged function

1. Write `SECURITY DEFINER` only when one transaction must cross RLS. A Server Action's write function runs as `security invoker`, or as definer when (a) no role, not even `service_role`, executes a volatile `app_private` function it reaches; (b) only `service_role` executes it; (c) it rechecks the actor (step 3); (d) its `search_path` is `''`. `security_boundaries.sql` checks (a), (b) and (d) on public definer functions; review owns (c).
2. A public function is executable by `service_role` only, except `get_caller_memberships`, for the token's own person. An RLS helper goes into `app_private`, granted to `authenticated` only, and joins the definer-execution inventory with its policy.
3. The server caller resolves organization and role first; the function rechecks the actor with `app_private.effective_member_role`. Without an organization argument, each call carries a `tenant-scope:` comment.
4. An `app_private` function reading tenant rows takes `p_organization_id` or a tenant row, or `security_boundaries.sql` exempts it.
5. Run step 2 of [Verify your work](#verify-your-work) and `effective-member-checks.test.ts`. A `-- member-read:` comment excuses one read.

Wrong turn: granting `authenticated`, so browsers run the function past every policy.

### Add a storage path

Start the key with the organization id; the server builds the rest, never from client input. Authorize, then sign a short-lived URL with `lib/storage/r2.ts` ([document storage](document-storage-and-access.md)).

### Log a failure

Call `logError('<function>: <what failed>', error)` from `lib/logging.ts`, which keeps only its name, code and status. Keep the label free of recipients, codes, links, row values and provider bodies.

### Profile a customer export

Offline, the owner runs `bun scripts/migration/profile-export.ts <export-folder>` or `bun run --silent migration:structure-probe -- --in <folder> --out <folder>`; each writes only self-checked structure. The probe's `<out>.index.tsv` names source files; it stays outside the copied output, away from agents. The [read guard](machine-setup.md#agent-keys) closes raw documents (`~/willert/`) to agents.

## Trust boundaries

### Requests

- **Server Actions.** Every exported action and [agent tool](../features/ai-automations.md#add-an-agent-tool) has a boundary test for a foreign id or lower role, unless it is self-scoped and takes no id.
- **Route handlers.** `lib/security/route-inventory.test.ts` names how each handler authenticates its caller. The cross-site IDS basket return (`/api/ids/warenkorb/<token>`) takes only its one-time token, never a cookie; `/api/ids/shop` only same-origin form posts. No response or redirect carries error details.
- **Auth links.** No browser client reads a URL session (`auth-url-session.spec.ts`). A GET redeems an invite only after a code exchange in that request; a reset hash waits in an httpOnly cookie for the reset page's click (`lib/auth/recovery-link.ts`).
- **Email in URLs.** No URL carries a provider message or email address. The next step reads the address from its page's httpOnly cookie (`lib/auth/address-cookies.ts`), the invite row, or the session.
- **Page routing.** `proxy.ts` sends sessionless visitors away from every authenticated area; route new ones there. `app/(app)/layout.tsx` rechecks the session and is the authority.
- **Identity failure.** An incomplete identity check is a failure, never a sign-out or access: pages show the error page, route handlers a private 500 or 503, the auth callback `/auth/unavailable`; the proxy passes on. `lib/auth/identity-errors.ts` classifies; `lib/supabase/session-guard.ts` keeps the session. auth-js retries each renewal about 25 seconds during an outage.
- **Phone.** Keychain or Keystore protects token and [day](phone-store.md) keys. Sign-out deletes tokens and day. A [damaged store](../decisions/0013-native-mobile-app.md#amendment-2026-12-25-leaving-with-unsent-time) keeps the encrypted day and key until manual reset. Requests bind person, organization and sign-in without redirects. Only Auth or server refusal ends access. [Offline or expired-token sign-out](architecture.md#sign-in-and-session) leaves Auth's session.
- **Redirects.** A return destination goes through `resolveSafeReturnPath` (same-origin path), after sign-in (`?next=`) through `readReturnPath`. An invite code is a UUID before the app echoes it.
- **Organization.** The cookie and `X-WerkFlow-Organization` are hints; the server selects only a current membership ([0010](../decisions/0010-offline-field-sync-contract.md#amendment-2026-12-03-selecting-an-organization-with-a-request-header)).
- **Joining.** Join codes are cryptographically random and create only a join request; Admin or Büro approval creates the membership in one database function.
- **Cross-organization writes.** Check organization and applicable person against the caller. Validated same-organization operations with mismatched `actorUserId` write nothing (`retry` `unauthenticated`).
- **Abuse limits.** Each action of `lib/security/rate-limit.ts` passes a limit per subject. A limiter that cannot decide refuses; the health check proceeds. A subject reaches the database only as a keyed hash.

### Database

- RLS restricts every client read by role and assignment. `supabase/tests/client_read_boundaries.sql` proves an employee reads only their own jobs, assignments and projects, and a suspended member nothing. Extend it per role-limited table.
- RLS checks effective personnel access wherever a policy or its helper reads `organization_members`, `job_assignments` or `employee_records`.
- **Project lead.** `app_private.work_lead_scope` alone decides who leads. A lead reads Arbeitsnachweise (`authorizeWorkArtifactRead`) and priceless order scope (`readWorkScope`, `offer-prices.spec.ts`), writes only `change_work` reviews.
- Client roles write no table directly, except a user's own name and avatar.
- Grant the sequence privileges each insert needs. The service role bypasses RLS, not SQL privileges.
- A ledger table refuses direct UPDATE and DELETE, also for privileged roles, with a real denial and a permitted-cleanup assertion. Cascade or reference-nulling follows the domain's retention rule.
- **Closed periods.** A closed period freezes its month's recorded time for every writer, service role included. Triggers raise SQLSTATE `WFP01`; `isPeriodClosedError` maps it to `period_closed`. Absence writes lock it and pass. An open session begun before its end refuses the close (`period_open_sessions`).
- **Account and email change.** Transitions stay atomic and server-only. One service-only RPC serializes every challenge transition per account. Per-mailbox send windows survive a wizard reset. A completion claim permits one Auth update. Client roles read neither state table.
- A seeded demo account's password is made per run; PROD refuses a chosen one (`lib/security/demo-member-password.test.ts`).

### Realtime

RLS and column grants govern INSERT and UPDATE delivery. Raw DELETE and TRUNCATE publication is off; deletion notices reach only current members. An event only signals a read through an authorized reader. [Realtime and caching](realtime-and-caching.md#realtime-model) owns the transport.

### Files

Buckets are private. Server code authorizes the target and signs a short-lived URL for a staging key; each finalization copies it to its own key and checks it. The storage adapter and admin client never reach the browser. A Server Action never takes file bytes; only reviewed writers store a server-generated file.

### Mail and providers

Edge functions accept only the project's secret keys and escape interpolated values. The email-change code is stored as a keyed hash over user id and code. Provider failure or missing configuration returns a stable code. Document mail goes through `lib/delivery/document-delivery.ts`: recorded first, attachment hash-checked. `lib/usage-statistics/capture.ts` alone sends PostHog personless server events for organizations in `POSTHOG_ORGANIZATION_IDS`; its test fails on other properties or senders.

### Browser

Responses carry the hardening headers and enforced CSP from `buildSecurityHeaders` (`next.config.ts`); `frame-src` allows `blob:`, not `'self'` (`csp-report.ts`). The shop launch page has its own (`buildIdsLaunchContentSecurityPolicy`). Violations reach the unauthenticated `POST /api/csp-report`, which logs a redacted summary; an `eval` or foreign-origin report is a finding. Product code imports Zod through `lib/zod.ts`; `packages/contracts/src/zod-members.ts` turns off its `eval` probe.

The service worker (`/sw.js`, [versioned per build](../decisions/0010-offline-field-sync-contract.md#amendment-2026-11-13-the-build-writes-the-shells-version)) caches only the [static](../decisions/0010-offline-field-sync-contract.md#amendment-2026-11-14-the-shell-requests-send-the-origins-cookies) offline page and its build files. Sign-out and organization switch delete its caches and the stored day ([one exception](#known-residual-exposure)); unsent work stays, untrusted ([decision 0010](../decisions/0010-offline-field-sync-contract.md#device-data)).

### Server caches

A reader cached across requests throws `CachedReadError` on a failed read; the cache never keeps a failure.

### Supply chain

Releases, full runs and dependency changes audit dependencies. Nightly and look-ahead update `CI alert: dependency advisories`. Unreviewed findings, registry silence and invalid exceptions fail. Only releases and full runs of `main` may [carry](../decisions/0012-pull-requests-ci-and-releases.md#amendment-2027-01-01-a-full-run-of-main-passes-an-advisory-production-already-has) production's exact package version and advisory without new runtime use. Pin outside actions by SHA and release.

`bunfig.toml` gates release age, `dependency-reasons.json` new dependencies.

## Never

- Restrict only in the UI.
- Trust an id, organization or role the client sent.
- Export a helper from a `'use server'` module.
- Grant to `anon`, or leave a table without RLS or a client grant without a policy.
- Call `signOut()` without an explicit scope.
- Write the production project ref outside `scripts/`.
- Render a string as HTML or evaluate it as code.
- Log personal data, codes, provider bodies or a raw error object; use `logError`, never `console`.
- Cache a permission fact across requests, or an authenticated response at the CDN.
- Add a retry or cookie fallback that turns a failed identity check into access.
- Write to PROD outside the `release` and `rollback` workflows.
- Pass a secret as a program argument in a script: other local users read it in `/proc` (`curl-headers.sh`).
- Read PROD data in an agent session: results reach the model provider ([which tool reaches what](environments.md#which-tool-reaches-what)).
- Keep an account-wide token or a PROD key where agents read, except `.env.live-backup` in the owner's [production session](environments.md#work-on-production): agents hold only [agent keys](machine-setup.md#agent-keys).
- Start a sign-in or run the Vercel CLI as an agent: the owner cannot tell who asked, and the token reaches PROD (`refuse-account-sign-in.ts`). Sign-ins are numbered owner steps (machine, window, command, what the owner sees) under "Owner queue", then [a question thread](../../.claude/skills/run-epic/SKILL.md#ask-the-owner).

## Verify your work

1. `Check` is green.
2. For a migration, policy or privileged function: `bun run test:verify --group sql:security`, plus the table's or function's SQL group. Then `bun run migrations:check` and `bun run types:check -- --local`.
3. For a dependency change: `bun run security:dependencies`.
4. `staging.yml` checks staging's grants, publication and deletion triggers per merge. Failure opens `CI alert: staging`. Before releases, the [cloud canary](testing.md#commands) adds mail authorization and Realtime delivery to foreign or removed receivers.
5. Record which permission check guards each new operation and why it fits, and every residual exposure with the owner's acceptance, in the slice record or the commit body.

## Known residual exposure

Owner-accepted, until closed.

- The script policy allows `'unsafe-inline'`, so injected inline scripts run: `cacheComponents` rules out a per-request nonce. `htmlSinkSelectors` lint keeps product code free of injection points.
- No edge rate limit covers every request (owner's Vercel plan decision); app and Supabase Auth limit only their own operations.
- Six-digit Supabase Auth codes, recovery included, can be guessed within `rate_limit_verify`'s per-IP allowance.
- The deletion transport gives current members a deleted row's identity, never its content.
- The code step's httpOnly `/verify` cookie keeps the address up to one hour.
- The `health` edge function has no rate limit; a constant-time 64-hex token bounds it.
- Member removal refuses targets with recorded time; `P1-33` owns offboarding and asset return.
- Organization deletion removes files after rows; one whose delete or recheck fails stays under its prefix, logged, unreachable through the app.
- Dev-tool advisories in `lib/security/dependency-exceptions.json`.
- A coworker's Arbeitsnachweis detail hides the customer signer's name; an exported report, a job or project document, shows it to all its readers (owner decision, werk-flow/werkflow-planning#241).
- Unverified without a stronger token: R2 CORS rules and Vercel environment scopes.
- In the owner's production session, only the read hook guards `.env.live-backup`'s PROD keys in a checkout. An agent's [bypass secret](machine-setup.md#agent-keys) also opens PROD's protected deployment links, past some of Vercel's firewall and bot protection (werk-flow/werkflow-planning#564).
- WerkFlow KI injection ([owner-accepted](../features/ai-automations.md#current-product-baseline)): wrong drafts, cards or attacker contacts; never a leak or an unconfirmed change past a draft.
- Admin and Büro order under stored [wholesaler logins](../features/inventory.md#current-product-baseline); [opening the shop](../features/inventory.md#opening-a-wholesalers-shop) leaves the password in the launch page a second, the return key in Vercel's request logs 45 minutes (werk-flow/werkflow-planning#15, Owner queue 10 and 13).
- Stored days outlive access ([0010](../decisions/0010-offline-field-sync-contract.md#amendment-2026-11-12-owner-accepted-residual-exposure)). Owner accepted 2026-12-04: [the exception](../decisions/0010-offline-field-sync-contract.md#amendment-2026-12-04-reading-a-jobs-field-work-pack) retains their active job pack past midnight until session start plus 24 hours. Online refusal wipes it.
- Unsent work survives sign-out in the unlocked browser profile, displayed only to its person (werk-flow/werkflow-planning#22, OQ-4). [Report drafts](../decisions/0010-offline-field-sync-contract.md#amendment-2026-11-12-report-drafts) retain text and photos 7 days after lost access, then until next use. Unsent [drafts and time events](../decisions/0010-offline-field-sync-contract.md#amendment-2026-11-12-the-time-outbox) remain until sent or deleted; [unreadable drafts](../decisions/0010-offline-field-sync-contract.md#amendment-2026-11-12-stored-records-stay-readable) until deleted.

## Revocation boundaries

| Consumer | Enforcement and limit |
| --- | --- |
| Privileged server reads and actions | Identity, membership, role, object and lifecycle rules load again per request and render. Scheduled restrictions apply at read time. |
| Direct database clients | RLS consults current membership and effective personnel access. A valid JWT alone grants no organization access. |
| Realtime | [Realtime](#realtime). Freshness inside one organization proves no tenant denial. |
| Signed file URLs already issued | Revocation stops signing. Bearer URLs work until expiry. Field-sync job downloads last 60 seconds (`FIELD_JOB_DOCUMENT_URL_EXPIRES_SECONDS`). |
| Auth sessions | [Supabase sign-out](https://supabase.com/docs/guides/auth/signout) lets an issued access token live until expiry. In an incident, suspend operational access ([runbook](recovery-and-incidents.md)). |

## Sensitive data and owner decisions

| Data | Purpose and access | Retention |
| --- | --- | --- |
| Customer contacts and invoice delivery, sites, work, signatures | Operations, by role and assignment. | Keep history, trash and versions. The owner sets contractual retention and deletion before client import; guess none. |
| Personnel, sickness, time, payroll and organization exports | Employment operations, through personnel access classes and releases. An export leaves the app's access control. | The owner decides lawful purpose, recipients and retention. Ended access never authorizes deleting employment or time history. Export archives: [due for deletion](document-storage-and-access.md#storage-cleanup) 7 days after their build began. |
| Dictated speech | Stays on the phone ([0013](../decisions/0013-native-mobile-app.md#amendment-2026-12-30-the-dictation-engine-is-our-own-module)); the form sends its text. | None; refused words until the form closes. |
| Photo cases | Caller's contact, answers, photos; Admin and Büro. | [Periods](../features/automations.md#current-product-baseline). |
| Refused phone operations | For the office ([0010](../decisions/0010-offline-field-sync-contract.md#amendment-2026-12-11-the-refusal-record)). No free text; Admin and Büro only. | 90 days after settlement; erased with the person's account. |
| Mail | Invitations, codes, business documents. | The provider keeps metadata; a delivery stays with its document. |
| Account deletion requests | Who, where, when; Admin only. | Until withdrawal or ended access. One committed just after, or after an unwritten planned end, stays hidden in Aufgaben until access changes or membership ends. |
| Deleted logins | The name; Auth keeps an address hash. | Until the last personnel record goes. |
| Logs, traces, test artifacts | Diagnosis; synthetic fixtures. | Limit access; export no secrets. Ignored files stay, unencrypted. |
| Backups and retained file versions | Recovery; database backups hold no files. | [Runbook](recovery-and-incidents.md): coverage and accepted loss. A live deletion erases no backup. |

Before importing client data, the owner keeps the providers' data-processing agreements ([Supabase](https://supabase.com/legal/customer-resources/data-processing-addendum), [Vercel](https://vercel.com/legal/dpa), [Cloudflare](https://www.cloudflare.com/cloudflare-customer-dpa/), [Resend](https://resend.com/legal/dpa), [PostHog](https://posthog.com/dpa)) and settles responsibilities, retention and setup. EU locations alone prove no GDPR compliance. Per-person analytics or session replay needs owner approval.

## Read-request authorization reuse

One GET request may share its identity and membership reads through `lib/data/read-request-cache.ts`.

- Never wrap a Server Action or mutation. Never pass caller-supplied authorization context into a `'use server'` export.
- A requested organization must equal the resolved active one.
- The privileged profile lookup always reads through the caller's RLS.
- A new consumer extends `lib/data/read-request-cache.test.ts`. Job-access facts share one read per render or GET scope (`lib/jobs/job-access-reads.ts`) and read fresh in a Server Action.

Membership alone authorizes no retained data of a removed employee; clock-state reads check current membership themselves.

## Calendar correction input boundary

A calendar gesture sends source references and proposed boundaries to the one correction action. The server reloads the source facts inside the organization, refuses a stale or partial replacement, and takes no accounting context from the client. A correction commits only while the time revision captured before validation is current. Readers filter correction history by the person's currently linked record.
