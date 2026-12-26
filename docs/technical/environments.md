# Environments

WerkFlow runs on two cloud backends ([decision 0003](../decisions/0003-dev-prod-environment-split.md)) and a local Supabase stack for application tests ([decision 0006](../decisions/0006-testing-architecture.md)).

## The two cloud backends

|  | Production | Dev |
| --- | --- | --- |
| Supabase project | `jbgaqpdjauzoocplgdsn` | `mbkkzuqjbdvzelqvuzcn` ("WerkFlow App Dev") |
| Supabase organization | "WerkFlow" (`svxdwqapsmvfkchswonc`), Pro plan | The same |
| Region | AWS eu-central-1 | The same, on purpose |
| R2 bucket (EU jurisdiction) | `werkflow-documents-prod` | `werkflow-documents-dev` (CORS allows localhost and the staging URL) |
| Serves | The deployed app and real customers | Local development, the cloud canary, the partner preview, scoped provider checks |
| Auth site URL | `https://app.werk-flow.app` | `http://localhost:3000` |

Both run Micro compute for one business. Latency rises steeply with concurrency; canary timings prove no capacity.

### Vercel

- Set variables for Production (PROD project, bucket and domain) and Preview (DEV project, bucket and staging as `NEXT_PUBLIC_SITE_URL`, the [IDS basket return](../features/inventory.md#opening-a-wholesalers-shop)'s origin).
- Staging (`https://werkflow-app-git-main-werkflows-projects.vercel.app`, behind Vercel Authentication) can lag behind `main`. Allow DEV Auth redirects there for invites and passwords.
- Git builds `production` on [release](#release-and-rollback). At 17:00 Berlin the nightly dispatches `staging.yml` if `main` changed since the last successful dispatch or none succeeded. [Deploy manually](../../.claude/skills/staging-journey/SKILL.md#before-you-start) with `gh workflow run staging.yml --ref main`.
- The Ignored Build Step cancels other builds without failure mail, even without `vercel.json` (`git.deploymentEnabled`). Health fails if it differs from `.github/vercel/ignored-build-step.sh`. Update both together.
- `SUPABASE_ACCESS_TOKEN` is never on Vercel.

### Provider configuration

Match Auth settings, mail templates, SMTP and rate limits across projects in their dashboards.

- After changing PROD Auth, run [PROD inspection](#which-tool-reaches-what) with `-f auth=compare`. `apply` copies mail fields to DEV.
- `bun run auth:check` compares DEV Auth with `lib/security/supabase-project-checks.ts`. Update both together.
- Owner decisions: skip point-in-time recovery, database network restrictions, Supabase branching and GitHub's deploy integration. Enable signup CAPTCHA at public launch.
- Owner duties no API covers: Supabase account MFA and a second organization owner.

## Credentials

Every owner step for a new key asks for its expiry date and the old key's revocation.

- Each Monday, `health.yml` tests credentials read-only and checks tracked dates. It warns within 30 days and fails after expiry, or when GitHub or Vercel reports another date. Either opens or updates "Weekly health check failed". [Production alerts](recovery-and-incidents.md#monitoring) assign the owner.
- `GET /api/health` and the Supabase `health` function require `x-health-check-token` and return only runtime check names and states.
- Set function secrets in the dashboard. `supabase secrets set` uploads the checkout's mail capture settings and stops hosted mail (`local_mail_capture`, `refuse-account-sign-in.ts`).

| Credential | Lives in | Used by | Expires | Rotate |
| --- | --- | --- | --- | --- |
| `SUPABASE_ACCESS_TOKEN` | GitHub repository secret | Staging, release, rollback: deploy edge functions; never database read | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Supabase Access Tokens; `gh secret set`; revoke the old. Update its `credential-expiry.tsv` date. |
| `SUPABASE_DEV_READ_TOKEN` | GitHub repository secret | Release, staging: read-only SQL on DEV | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Supabase Access Tokens: `werkflow-dev-ledger-read`, DEV, Database read only. `gh secret set`, run `health.yml`, revoke the old. Update its `credential-expiry.tsv` date. |
| `PROD_INSPECT_SUPABASE_TOKEN` | Environment `production` | The [PROD inspection](#which-tool-reaches-what) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Supabase Access Tokens: PROD, read-only: Database, Advisors, Auth config. `gh secret set --env production`, revoke the old. Update its `credential-expiry.tsv` date. |
| `DEV_INSPECT_SUPABASE_TOKEN` | Environment `production` | The [PROD inspection](#which-tool-reaches-what) reads DEV | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Supabase Access Tokens: DEV, read-only: Database, Auth config. `gh secret set --env production`, revoke the old. Update its `credential-expiry.tsv` date. |
| `DEV_AUTH_SYNC_SUPABASE_TOKEN` | Unset in environment `production` | [PROD inspection](#which-tool-reaches-what), `auth: apply` | Unset | Supabase token scoped to DEV with Auth config and Project settings write. `gh secret set --env production`. |
| [Agent keys](machine-setup.md#agent-keys) | Agent machines | Agents | Per key | [There](machine-setup.md#agent-keys) |
| `VERCEL_TOKEN` | GitHub repository secret | Staging deploys, release and rollback promote | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Vercel Tokens, team-scoped; `gh secret set`; revoke the old. Update its `credential-expiry.tsv` date. |
| `PROD_WATCH_VERCEL_TOKEN` | Environment `production` | The [production watcher](recovery-and-incidents.md#monitoring) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Vercel Tokens: `werkflow-PROD-watch-github`, team-scoped; `gh secret set --env production`, run `prod-watch.yml`, revoke the old. Update its `credential-expiry.tsv` date. |
| Boat API key | `~/.config/werkflow/boat-api-key`, [mode 600](boat-verification.md#the-key-contract) | [Boat](boat-verification.md) | `boat-api-key.expires` (the Boat runner warns) | [Renew](boat-verification.md#renew-the-key) |
| `WERKFLOW_DATANORM_TOKEN` | Vercel, Production and Preview, Sensitive | Vercel builds fetch the private reader (`lib/inventory/wholesaler-reader-install.ts`) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Owner's fine-grained GitHub token: `werk-flow/werkflow-datanorm` only, Contents read-only, longest expiry. Set both Vercel rows, redeploy, revoke old. Update its `credential-expiry.tsv` date. Delete once the reader moves here. |
| `SIBLING_REPOSITORIES_TOKEN` | GitHub repository secret | CI clones werkflow-business for `docs:check` | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Owner's fine-grained GitHub token: `werk-flow/werkflow-business` Contents read-only. `gh secret set`, revoke the old. Update its `credential-expiry.tsv` date. |
| `DEV_DATABASE_URL` | GitHub repository secret | Staging: `supabase db push` | With its password | DEV Database settings: reset the password; `gh secret set` the new connection string. |
| `PROD_DATABASE_URL` | GitHub environment `production` | Release: `supabase db push` | With its password | As for DEV, with `gh secret set --env production`. |
| `PRODUCTION_DEPLOY_KEY` | GitHub environment `production` | Release: advances `production` | Never | `ssh-keygen -t ed25519`, add its public half as a write deploy key, `gh secret set PRODUCTION_DEPLOY_KEY --env production`, delete the old one. |
| `HEALTH_CHECK_TOKEN` | GitHub repository secret, Vercel (both rows), Supabase secrets of DEV and PROD | The health endpoints and the weekly run | Never | One new value (`openssl rand -hex 32`): `gh secret set`, both Vercel rows, both Supabase dashboards; redeploy both. |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | GitHub repository secret; Vercel | The weekly run past staging's protection | Never | Vercel, Protection Bypass for Automation: regenerate, `gh secret set`. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Vercel | Supabase clients | Never | Supabase API keys: create one, set it in Vercel, redeploy, delete the old one. |
| `SUPABASE_SECRET_KEY` | Vercel | Admin client, edge-function calls | Never | As above. The functions accept every secret key of their project. |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Vercel: R2 Account Token dev (Preview), prod (Production) | Document storage | Never | Cloudflare R2, Manage API tokens. Scope to the bucket, set both, redeploy, delete the old. |
| `CRON_SECRET` | Vercel, Production | Vercel Cron: [storage purge](document-storage-and-access.md#storage-cleanup), [report deletion](../features/problem-reports.md#current-product-baseline) and [reconciliation](../features/commercial-and-finance.md#current-product-baseline) | Never | `openssl rand -hex 32`, redeploy. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_MONTHLY_PRICE_ID` | Vercel Preview (sandbox); Production empty until go-live | `lib/werkflow-billing/`, `lib/subscription/` | Never | Roll in Stripe, set, redeploy. |
| `WERKFLOW_SELLER_*` | Vercel | `lib/werkflow-billing/seller.ts`; `_VAT_ID` optional | Never | Set, redeploy. |
| `PROBLEM_REPORT_HANDOUT_SECRET` | Vercel; `~/.config/werkflow/problem-report-handout.env`, mode 600, with `PROBLEM_REPORT_HANDOUT_ORIGIN` and an optional `VERCEL_AUTOMATION_BYPASS_SECRET`, on each machine that runs report threads | The [hand-out](problem-report-scrubbing.md#hand-out): `report-dispatch`, `scripts/report-thread.ts` | Never | `openssl rand -hex 32` on Vercel and in each file, redeploy. |
| `SUPPORT_USER_IDS` | Vercel, Production and Preview (PROD ids, DEV ids) | [Support allowlist](../features/problem-reports.md#current-product-baseline) | Never | Set, redeploy. |
| `POSTHOG_PROJECT_API_KEY`, `POSTHOG_ORGANIZATION_IDS` | Vercel | [Usage statistics](security.md#mail-and-providers) | Never | Rotate in PostHog, redeploy. |
| `WHOLESALER_ACCESS_KEY`, `OMD_CLIENTS` | Vercel, Sensitive | `lib/wholesaler-access/` | Never | Key: `1:`+`openssl rand -base64 32`; prepend `2:<new>,`, keep used versions. Clients: JSON wholesaler→id. Redeploy. |
| `EMAIL_OTP_HASH_SECRET` | Vercel | Email-change code hashes and rate-limit subjects | Never | Only after a leak: it voids pending email-change codes and restarts rate-limit windows. |
| `RESEND_API_KEY`, `FROM_EMAIL` | Supabase secrets, one key per project; Vercel | Mail functions; `lib/delivery/send-email.ts` | Never | Resend: new sending key per project, set in Supabase secrets and Vercel, redeploy, delete the old. |
| `WERKFLOW_ALARM_EMAIL`, `WERKFLOW_BILLING_REPLY_TO`, `RESEND_WEBHOOK_SECRET` | Vercel | Alarm, reply-to, webhook | Never | Set, redeploy. |
| `WERKFLOW_KI_ANTHROPIC_KEY` (Production) | Vercel Production, Sensitive | [KI model calls](../features/ai-automations.md#current-product-baseline) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Anthropic Console: new key; set, redeploy, revoke the old. Update its `credential-expiry.tsv` date. |
| `WERKFLOW_KI_ANTHROPIC_KEY` (Preview) | Vercel Preview, Sensitive | [KI model calls](../features/ai-automations.md#current-product-baseline) | [Tracked date](../../.github/scripts/credential-expiry.tsv) | Anthropic Console: new key; set, redeploy, revoke the old. Update its `credential-expiry.tsv` date. |
| Owner token review | Token pages: Supabase, Vercel, GitHub, Anthropic | Finds keys without a row | [Tracked date](../../.github/scripts/credential-expiry.tsv) | The owner sends each key's name and expiry date. Revoke or add a key without a row. Move the `credential-expiry.tsv` date three months on. |

Supabase injects `SUPABASE_SECRET_KEYS` into every function. `supabase_secret_keys` checks that mail functions read it. Health checks only dates for workstation tokens, `WERKFLOW_DATANORM_TOKEN` and `WERKFLOW_KI_ANTHROPIC_KEY`, and skips `WHOLESALER_ACCESS_KEY`.

## The local test stack

Test groups run on the Supabase CLI's Docker composition: Docker Engine in WSL Ubuntu, Colima on macOS. `supabase/config.toml` owns ports, auth posture, storage bucket and mail capture.

- A workstation's stack holds only `main`'s schema. `check:changed` fails on any other change.
- The keys are the CLI's shared defaults, not secrets.
- Auth mail lands in Mailpit.
- Analytics is off (Logflare filled the disk); the lab recorder reads Kong's access log through `docker logs`.
- PostgREST truncates at its row limit without an error, locally and hosted. Read in pages ([add a list](realtime-and-caching.md#add-a-list)). Never raise the limit to hide the bound.
- The stack answers on `http://127.0.0.1:54321`. `bun run env:local` writes that origin and this checkout's test-server origin into `.env.local`. Rebuild after a switch: `NEXT_PUBLIC_*` values are baked into the build.
- A reset or crash stops the edge runtime; the test server and CI wait start it.
- After a change to `[edge_runtime.secrets]`, reload the edge runtime, which keeps its old configuration, and verify the capture endpoint before an email browser group.

## Env-file ownership

`.env.local` selects the backend. Next.js loads no gitignored `-backup` file.

```bash
bun run env:local  # the local Supabase stack (application tests)
bun run env:dev    # the cloud dev backend (canary, live inspection)
bun run env:prod   # PRODUCTION (owner)
```

## Which tool reaches what

Agents never read PROD data through any tool: results reach the model provider; the table lists allowed metadata. Hooks enforce this in Claude Code and Codex; the [backlog](enforcement-ladder-backlog.md) records the paths they miss. `.claude/hooks/refuse-production-mcp.ts` refuses an MCP tool that reaches the production Supabase project, or returns Vercel's logs, build events or traces. Preview runtime logs and staging build logs pass (`stagingDeploymentJobs`). No agent signs in ([security](security.md#never)): `.claude/hooks/refuse-account-sign-in.ts` refuses the sign-in commands it lists and every Vercel CLI call. Keep the `Supabase project` row's shape: the MCP hook reads the production ref there.

| Access path | Prod | Dev | Notes |
| --- | --- | --- | --- |
| claude.ai Supabase connector | no | no | Organization-wide: the MCP hook refuses it here, `deniedMcpServers` in `~/.claude/settings.json` elsewhere. |
| MCP server `supabase` | never | read only | `scripts/mcp/supabase-dev.ts` on the [agent token](machine-setup.md#agent-keys) ([step 4](machine-setup.md#set-up-a-new-machine)). |
| Supabase CLI (`bunx supabase`) | never link or push | read only | The repository links to the DEV ref only. Migrations and edge functions reach DEV through `staging.yml`. |
| PROD inspection (`prod-inspect.yml`) | structure only | compared | |
| Management API | through the PROD inspection only | read only | The `*:check` scripts, through `lib/security/dev-management-api.ts`. |
| R2 tokens | prod bucket only | dev bucket only | Runtime tokens cannot manage bucket settings. `scripts/setup-r2-cors.ts` needs a bucket-admin token. |
| Local stack | n/a | n/a | The Supabase CLI and psql through `docker exec`. MCP cannot reach it. |
| Vercel MCP connector | metadata and counts only | yes; staging build logs | Deployment state, aliases and `vercel.request.count` counts by the hook's `SAFE_DIMENSIONS` (`lib/security/production-access.ts`). The MCP hook refuses a decrypted environment value. |
| Vercel CLI | never | never | Not installed on agent machines. |
| Staging bypass, Stripe sandbox key | protected links only; never | staging; sandbox | [Agent keys](machine-setup.md#agent-keys) |

## The migration rule

1. Every schema change is a committed file in `supabase/migrations/` first. A PR carries at most one migration, with its regenerated types: `bun run types:generate -- --local` writes them and leaves the shared stack alone ([types on Boat](boat-verification.md#types-on-boat)). CI fails while the committed types differ. Only `bun run stack:sync` writes the [shared local stack](../../.claude/skills/supabase-live-workflow/SKILL.md#the-shared-local-stack), from `main`. Keep the version `supabase migration new` stamps. Rename only when `bun run migrations:order` says so: for a version `main` or an open PR holds, or an object a higher `main` version changes.
2. A migration that creates a table follows [add a table](security.md#add-a-table).
3. On `main`, every push and dispatch of `staging.yml` runs `supabase db push --include-all` on DEV and deploys edge functions. Only dispatches then deploy that commit to staging via REST. Never migrate DEV manually. `bun run migrations:check` and the canary detect divergent history. CI's SQL job (`advisors:check:local`) and DEV (`advisors:check`) reject unreviewed findings and stale `ADVISOR_EXCEPTIONS` entries.
4. PROD receives migrations only through the `release` workflow, once DEV's ledger holds each ([Release and rollback](#release-and-rollback)). Never link, push or apply a migration to PROD by hand.
5. Migrations are expand-only: the previous release must work against the new schema (Instant Rollback). Add the replacement first. A drop or rename waits until a release has replaced the build that used the object. `bun run migrations:order` checks new files through `lib/testing/local-stack/migration-compatibility.ts`. It refuses a statement the previous code may not survive, including a changed function signature or parameter name, unless the comment directly above it reads `-- @destructive: after release <production commit>: <reason>`. CHECK and foreign-key constraints on existing tables require `not valid`, even with a marker, to skip existing-row scans. Function bodies and return shapes stay review points.
6. Product code tolerates values it does not know yet, such as an enum value a newer release writes. The [backlog](enforcement-ladder-backlog.md) lists the reads that do not yet. A release that writes a new value to one of them is not rollback-safe, and its PR says so.
7. Never edit the `*baseline*` repair migrations.
8. A Realtime transport change has no expand step: pause writes, drain requests from the old app, change the database, deploy the compatible app, make open tabs reload, verify an authorized receiver, then reopen writes.

Between releases, a `@destructive` migration waits only for a production release and can break older staging builds until redeployment, so [deploy staging](#vercel) before use. `migrations:check`, `types:check` and `realtime:check` omit whole schemas and function bodies. `lib/testing/local-stack/migration-targets.ts` names order gate limits. [PROD inspection](#which-tool-reaches-what) fails on drift by comparing app object hashes once both ledgers match.

## Work in a worktree

T3 Code gives every thread its own worktree and runs `scripts/setup-worktree.ts`.

- Wait for `.t3/setup-done` before any command. While setup itself waits, `.t3/setup-running` says why (`lib/testing/runner/setup-turn.ts`). On `.t3/setup-failed`, fix it and rerun `bun scripts/setup-worktree.ts`.
- After `bun.lock` or `lib/inventory/wholesaler-reader-pin.json` changes, run `bun install --frozen-lockfile`; until then `check:changed` and `test:verify` refuse.
- A checkout keeps its own `.next`, workspace lock, `.agent-logs/` and ports (`lib/testing/runner/app-port.ts`).
- Every worktree shares one local stack. Worktrees' browser groups run side by side, except one that measures or restarts a stack service: it holds the stack alone (`lib/testing/runner/stack-lock.ts`).
- `bun run check:changed`, `test:verify`, `typecheck`, `build` (a test server's too), `lint` over 150 files or without room, and `test:unit` over 20 convention tests take a machine-wide slot (`lib/testing/runner/heavy-slot.ts`): the first unless the machine is blocked, further ones with room under the load line (`bun run room`). Where the agents' memory limit never holds one, as on the PC, `typecheck` and `check:changed` are refused at once: the draft's `Check` runs them. Serving and CI take none. A hook refuses direct whole-repository `tsc`, any `eslint` or `next build`, naming the slot command (`lib/testing/runner/heavy-command.ts`). Other heavy work: `bun scripts/heavy.ts -- <command>`.
- Hooks refuse a device boot or local thread start without room, and a thread above the load line or at Codex's usage limit (`lib/testing/runner/device-room.ts`, `child-start.ts`, `codex-limit.ts`). Wait for room with `bun run room --wait device` or `--wait thread`. Shut devices down.
- `supabase stop` affects every worktree; the edit guard refuses it while one holds the stack. A hook refuses a second stack (`lib/testing/runner/second-stack.ts`). [Reset steps](../../.claude/skills/supabase-live-workflow/SKILL.md#reset-the-shared-stack).

## Work on production

- Production-local sessions are the owner's, in the root checkout: once `bun run prod-key:unlink` passes, restore `.env.live-backup` (mode 600), `bun run env:prod`, work, `bun run env:dev`; once that succeeds, delete it. No tests or bulk scripts.
- Owner demo data: `bun scripts/seed-demo-data.ts --target local|dev|prod` (PROD adds `--confirm-prod`) recreates the demo organizations, never the beta partner's; `local` also creates the owner. To sign in to `bun run dev` as one, seed DEV with your own `DEMO_MEMBER_PASSWORD` and run `bun run env:dev` first; PROD refuses one.

## Release and rollback

Vercel serves `production` on `app.werk-flow.app` ([decision 0012](../decisions/0012-pull-requests-ci-and-releases.md#releases)).

1. `.github/workflows/release.yml` ships a `main` commit to PROD only after a green full run ([release gate](testing.md#ci)). PROD is live weekdays by 05:00 Berlin: `ops/ci-alert.py` in `werk-flow/werkflow-planning` dispatches the release at 03:30 (`-f scheduled=true`). A scheduled run ships its starting commit only when `main` moved since `production` and its newest full run, or its own, passed. By hand, when a green `main` should not wait ("release main"): `gh workflow run release`, then `gh run watch`; `-f dry_run=true` prints a scheduled run's decision and checks a candidate's serving build (step 3). On failure, repair `main` by PR and release again; a rerun is safe.
2. Rollback: `gh workflow run rollback.yml -f dry_run=false` switches the domain to the previous release's build (Vercel Instant Rollback), then redeploys that commit's edge functions. `-f target=<sha>` names an older release, or resumes one whose functions failed; without `dry_run=false` it only names the build. It takes only a build that served production, never older than a `@destructive` migration's release. It never moves `production` or touches the database (migration rule 6).
3. The last job checks production without reading data (`.github/scripts/release-smoke.sh`). If it fails, the coordinator thread, else the owner, runs the rollback (step 2) and reports. A failed rollback opens `CI alert: rollback` for the owner.
4. While the issue `Rollback in place` is open, scheduled releases hold. A release by hand, once `main` holds the fix, closes it.
5. Never roll back the database. Fix forward with a new migration. Point-in-time restore is a last resort, losing every write since the restore point ([recovery](recovery-and-incidents.md)).
