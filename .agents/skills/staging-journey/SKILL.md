---
name: staging-journey
description: Use when an agent must prove a flow on staging end to end without the owner: a test user and organization, sign-in past Vercel Authentication, a payment in the Stripe sandbox, rows, mails or webhooks checked afterwards, and cleanup. Covers `bun run staging:*`, the journey kit, staging's runtime logs, and how to write a new journey.
---

# Staging journeys

A staging journey drives the last commit of `main` deployed to staging in a real browser as a new user would, with this machine's [agent keys](../../../docs/technical/machine-setup.md#agent-keys). It finds what the test groups cannot see: staging data, configuration, Stripe sandbox and webhooks. It never gates CI or a release ([testing](../../../docs/technical/testing.md#ci)).

After a PR merges, run a journey if it changed a provider, the deployed configuration, or a flow across Stripe and the app. Merges update staging's backend. The deployed app can lag behind. Use the test groups for everything else.

## Before you start

1. `bun run agent-access:check` passes on this machine. Without its keys, report that and stop: never borrow another machine's key.
2. Use the [daily staging build](../../../docs/technical/environments.md#vercel). Never dispatch a build for a journey. Print the deployed commit with `bash .github/scripts/staging-deployed.sh`. A green run alone proves no deploy, because the build budget can pause it.
3. The script also names each newer run without a deploy. Report the URL of a `failure`. Wait for a run in progress. After `skipped`, staging is paused or its migration failed. The run says which. The app stays on the printed commit while the database moves ahead. If the script prints `none`, wait for a deployment.
4. Run `git fetch origin main`, then `git merge-base --is-ancestor <merged-commit> <deployed-commit>`. Use the PR's squash commit. Continue only on exit 0. If the build lacks the change, record the pending journey and check again after the next nightly.

## Commands

```bash
bun run staging:smoke                       # actor, sign-in, sandbox payment, dashboard, cleanup; 2 mails
bun run staging:invoice                     # E13's sandbox invoice for SEPA and card, members refused; 6 mails
bun run staging:photo-link                  # customer photos, live chart, AI costs, Auftrag, cleanup; 2 mails
bun run staging:photo-business              # a lasting business with a case in every stage, for the owner's test; 6 mails
bun run staging:cleanup                     # removes every run older than a day
bun run staging:cleanup -- --run <run id>   # removes one run now
```

For `staging:photo-link`, the staging app [releases automations](../../../docs/features/automations.md#current-product-baseline) for the new test organization after signup answers. The journey waits for the release before opening the office page. If it is missing, let cleanup finish. Check the deployed commit and [staging logs](#read-stagings-runtime-logs) for `provisionPhotoJourneyRelease`. Never insert a release by hand. The journey checks a further request, opens the case PDF, and reports calls, tokens, and US cents for each checked photo and the case. It cleans up only its own run. Keep printed ids out of public PRs. Never print the private issuance marker.

Run `staging:photo-business` only when the owner is going to test the photo link by hand. It keeps four runs: the Admin with the prepared cases, a `buero` and an `employee` member, and the Admin of a second business without the release. It writes the sign-ins, the unopened links and the pictures to send into the Admin's private folder and prints only the path of `owner-test.json`. Give the owner that path, never its content. Once the owner is done, remove each run with `staging:cleanup -- --run <run id> --actor <actor id>`, the Admin's before its members'. Without `--actor` the cleanup keeps the run and prints its actor's id. A setup that fails removes its own runs. If it prints `remove with staging:cleanup -- --run and --actor`, run that for each line: the sweep may skip them.

A journey prints one `[staging]` line per step with ids and states, and ends with `result=passed` or `result=failed`. A failure prints the kit's own words, or for a browser or provider error only the action and its kind, such as `locator.click failed (TimeoutError)`: the last printed step shows where it stopped. It takes no screenshot, since a page may render a provider's error body.

Start a journey that can outlast one tool call notified ([wait for a long run](../../../docs/technical/testing.md#wait-for-a-long-run)):

```bash
bun scripts/run-notified.ts --began "[staging] run" -- bun run staging:smoke
```

## Test mails

Staging and production share one Resend limit of 100 mails a day, which resets at 00:00 UTC. Mail to `resend.dev` counts. Past the limit, Resend refuses production's mail too, such as a sign-up code. Journeys therefore stop at 40 test mails a day (`lib/testing/staging/mail-share.ts`). Before `startJourney` hands out the kit that creates actors, it counts the day's mails in staging's request logs, which cover every machine. It refuses a run whose mails would pass the share, and any run while the count cannot be read. A log line can arrive some minutes late, so runs that start within minutes of each other can pass it by a run's mails.

After a refusal, tell your lead and run the journey after 00:00 UTC. Never raise the share to pass. The cloud canary sends 2 mails, which count, but the share never stops it.

## What the kit does

`scripts/staging/kit.ts` holds the pieces. Each journey uses them; none reads a key itself.

- **Actor.** `createActor` uses the secret key to confirm the user without a sign-up email. Resend simulates delivery to `delivered+agent-<role>-<run id>@resend.dev` for Admin billing mail and member invitations. Invite only the kit's `buero` and `employee` actors. Only the secret key can write the run id to app metadata. The kit stores the generated password in the gitignored folder `.agent-logs/staging/<run id>/` (file mode 600). The Admin creates `Agenten-Test <run id>` through onboarding. Only actors the kit issues can open the readers.
- **Browser.** `withStagingBrowser` allows only the staging app, its Supabase project and sandbox Checkout hosts. It aborts every other request, PROD included, and fails the journey when the journey's page navigates outside staging, except to a sandbox Checkout (`cs_test_`) or a signed download of an invoice original from staging's R2 bucket the app sends it to. When another page, such as a popup Stripe opens during the Checkout, navigates outside, the kit closes that page, and only that page, and prints its origin as `blocked`, as it prints every refused origin (`refusalOf`, `strayPageCloser`). It sends every request hop by hop and turns a page's redirect into a new navigation, so each redirect's target passes the same check before it is requested (`lib/testing/staging/route.ts`), and adds the bypass header only on requests to staging's host, never as a cookie (`lib/testing/staging/boundary.ts`, Tier 1). A journey that needs another origin adds it there, with a test. Service workers are off, since their requests miss the route. A page that redirects lands in two steps, so wait for the final URL (`expect(page).toHaveURL`) before acting on it. It refuses to start with `DEBUG` or `PWDEBUG` set: Playwright's debug log lists request headers.
- **Timing.** The kit hands an answer to the page only once all of it has arrived (`route.fetch`, then `route.fulfill`). A normal browser streams it, so there a save settles before its page part ends, and Next.js starts a waiting refresh earlier. A time or an extra page read measured here is therefore no proof of what a user sees. Use staging for order-independent facts, such as a server's response time or an answer's size, and measure the rest in a browser without interception.
- **Photos.** Only a verified `RunOrganization` passed to `withStagingBrowser` enables signed JPEG uploads and reads under that organization's photo paths in the staging bucket.
- **Payment.** `payInCheckout` pays the open sandbox Checkout with Stripe's test card `4242 4242 4242 4242` or its test IBAN `DE89370400440532013000`, which debits at once. Each of its steps waits for Stripe's own state, such as the address form that expands to postcode and town after the street is typed, and a failure names the step: `Checkout loaded`, `card selected`, `address shows postcode and town` or `submit reached onboarding`.
- **Readers.** `runOrganization` finds the organization named for the actor's run that the actor administers; `readDev` reads only that organization's rows, through the read-only staging token, and only the columns `READABLE_COLUMNS` lists: ids, states, amounts and times (`lib/testing/staging/readers.ts`, Tier 1). A journey that needs another column adds it there, never a name, an address or free text. `readStripe` reads a sandbox object or list with the restricted key, throws unless every object answers `livemode: false`, and returns only ids, states, amounts and times. `pendingInviteCode` reads the code of the run organization's pending invite for one role and adds it to the values no line may print: a member actor joins through it, since no agent receives the invite mail. `readOriginal` checks a downloaded original's embedded ZUGFeRD XML against the EN 16931 rules and its PDF/A-3 and Factur-X container marks, and returns its number, type, failed rule ids and missing marks only (`lib/testing/staging/original.ts`). Staging's mail records are rows like any other (`werkflow_billing_mails`: `kind`, `state`, `attempts`, `failure_code`), since agents hold no Resend key.
- **Cleanup.** `runActorsQuery` reads only addresses that match the user's run marker exactly. Normal cleanup includes older `agent+<run id>@werkflow-agents.test` addresses. Photo cleanup accepts only its run's new Admin address and checks the creation marker before changing the account. `selectRuns` checks the address and marker again and includes only `Agenten-Test <run id>` organizations that the actor administers (`lib/testing/staging/runs.ts`, Tier 1). Before sign-in, `cleanUp` rechecks the address and marker and sets a new password with the secret key. It deletes each organization through settings so the app ends the Stripe subscription. It then deletes the account and checks staging again. Any run left that is not retired fails cleanup.
- **Retirement.** The app keeps an organization that holds recorded working time, and its deletion dialog then names the refusal code in `data-retention-refusals` instead of asking for the name. When that code is exactly `has_time_records`, the cleanup retires the run instead of failing: it checks that the actor administers no other organization, cancels every running sandbox subscription of the organization's Stripe customer, then marks each member that is a run's actor and last the Admin with `werkflow_agent_retired: has_time_records` in their app metadata, through the secret key. The organization and recorded time stay intact. Every cleanup skips a retired run and prints it as `retired` with its ids and reason; nothing removes the mark. Any other refusal still fails (`retireReason`, `sweepPlan`). `staging:photo-business` marks its finished runs `owner_test` (`keepForOwner`): the sweep of old runs skips them too, and only a cleanup that names the actor removes it.
- **Printing.** `kit.log` prints ids and states and throws on a value that holds a key or the password, or looks like an address, a key or a URL with a query. Throw `StagingFailure` with your own words for a check that fails; any other error prints as its action and kind only (`failureText`).

## Read staging's runtime logs

Use the claude.ai Vercel connector, never the Vercel CLI: `get_runtime_logs` with the project `werkflow-app`, its team, `environment: "preview"`, and `since` set to the journey's start. Filter with `query` (an error code such as `werkflow_invoice_unreadable`) or `requestId`. The production hook refuses PROD's logs; never ask for `environment: "production"`. Logs are staging's own output, so they may name a test address: quote codes and ids only.

## Write a new journey

1. Add `scripts/staging/<journey>.ts` and its package script `staging:<journey>`, and name the file in `knip.ts` beside the others.
2. Add its mails to `MAILS_PER_RUN` and to its command above: two per payment and one per invited member.
3. Copy `smoke.ts`'s frame: start the journey with `startJourney`, make a run id, run the journey in `withStagingBrowser`, and call `cleanUp` in `finally`. For a run with one Admin and no invitees, follow `photo-link.ts` to limit cleanup to that actor and organization.
4. Act through the page as a user does: labels and roles, `hydrated(page)` before typing into a fresh page, a wait on the exact changed fact. Never sleep. Wrap a step whose wait shares its action with another, such as two `toHaveURL`, in `namedStep`, so its failure names the step.
5. Check outcomes with the readers on the run's organization (`runOrganization`). Print each through `kit.log`.
6. Put pure rules in `lib/testing/staging/` with a unit test; the network parts stay in `scripts/staging/`.
7. Run it on staging and report the outcome in the PR. Omit ids and secrets.

A step that needs more of the app, such as an invoice the webhook issues, waits for the row with `waitFor`, a bounded poll on the reader, never a fixed delay.

A member is an actor of its own run, invited through the Admin's Mitarbeiter page. `cleanUp` removes an Admin's run before its members': its organization's deletion ends the membership, which the member's account deletion waits for.

## Never

- Point the kit at PROD, another Vercel deployment or live Stripe, or loosen `requestVerdict`, `scopedReadQuery`, `sandboxAnswer` or `selectRuns`.
- Print, log, commit, screenshot or forward a key, the actor's password or a response body. Read the key file only through `lib/security/staging-agent-keys.ts`.
- Touch unmarked users or organizations. The beta partner also uses staging.
- Write to staging around the app: the token is read-only on purpose, and the secret key only creates, re-keys, reads and retires the run's actor.
- Remove a retired run's mark. A run retired for recorded working time is never cleaned again.
- Leave a run behind that is not retired, or an owner's test business the owner is done with. When a cleanup fails, rerun `bun run staging:cleanup -- --run <run id>`, with `--actor <actor id>` for an owner's test business, and report the run if it still fails.
- Treat a passing journey as a test group's proof, or a failing one as a flaky group: it is a finding about staging.
