# 0013 — Native mobile app

- **Status:** accepted (2026-12-03)
- **Date:** 2026-12-03
- **Owner:** Product owner (Tamay), who decided on 2026-12-03 to build a React Native app with Expo before V1, Google Play first (werk-flow/werkflow-planning#688). The research thread for #688 took the decisions below from that list and the evidence named here.
- **Affects:** the repository layout, every route a phone calls, sign-in on the phone, device storage, CI, releases, the design system and every feature spec's surfaces; [decision 0010](0010-offline-field-sync-contract.md) keeps the sync contract, [decision 0001](0001-infrastructure-stack.md#amendment-2026-12-03-the-auth-re-evaluation-before-the-mobile-app) the auth provider

## Context

Field workers lose signal for hours, and dictation (werk-flow/werkflow-planning#494) needs the phone's own speech engine. The owner settled the frame in #688: Expo with config plugins, a monorepo (`apps/web`, `apps/mobile`, `packages/*`), the native app as the field tool and the web app as the full product, versioned route handlers for the phone, enforced parity, a staging app, store builds and over-the-air updates. This record decides how. It holds what the code cannot say. Each fact names its source and the date it was read.

## Decision

### Offline sync: the 0010 contract, on SQLite

The native app keeps the [0010 contract](0010-offline-field-sync-contract.md) unchanged: the operation envelope, the outcome classes and codes, the replay rechecks, the conflict rules, the offline time window and the device data rules. Only the device layer is new.

1. **Device store.** `expo-sqlite` with SQLCipher holds the day snapshot, the time outbox and the report drafts, one database per installation. Every reader names person and organization, as in the web stores.
2. **Shared rules.** The pure rules move to a package that web and native import: the envelope and outcome types, the payload schemas, the shown-clock rule, the chain order and its stops, the seven-day limits. A spike measured the runtime import closure of these modules on 2026-12-03: none reaches `server-only`, `next/*` or a server Supabase client. Only `import type` edges do (`lib/roles.ts` imports `InviteRole` from a `'use server'` module); the extraction moves those types into plain type modules first.
3. **What the native client drops.** About half the web device code exists because a browser has tabs, eviction and pages without code: the static kept store in localStorage, Web Locks between tabs, the service worker shell, the wipe signal between tabs. One app process has none of these. The native outbox writes an action to SQLite in the same tap, sends in order from one queue, and keeps the 0010 invariants that remain: an action is on the device before any call, one chain per person and organization, a stop on `rejected` or `conflict`, a session end that sends, names and asks.
4. **Every native write is an operation.** Online or offline, the app sends an envelope to `/api/field-sync/v1/operations`; online it is sent at once. So recorded time has one replay path, and no second online path exists to keep equal.
5. **UI state.** Legend-State holds observable UI state on top of the store. Its sync plugins stay unused.

Rejected:

- **PowerSync.** Its reads come from sync rules (sync streams) evaluated by its own service against a logical replication stream of Postgres. Those rules decide which rows reach a phone, a second authorization layer next to `lib/org/action-context.ts`, written in another language and checked by no boundary test we own. Every rule change would need its own proof that it matches the app-layer checks: membership, role, assignment, revocation. It also adds a processor for personal data, and writes still go through our backend. It needs Postgres logical replication and its own service; PowerSync Cloud starts at US$49 a month on Pro, with an EU region (docs.powersync.com, Supabase guide and cloud instances; powersync.com/pricing; read 2026-12-03). Its upload queue hands writes to our own `uploadData()`, so it would replace only the device queue we already own. It wins only on read freshness, and the field app reads one day's assignments.
- **Legend-State's Supabase sync.** It reads and writes tables through PostgREST with RLS as the only lock, which owner decision 6 of #688 forbids (legendapp.com, v3 Supabase plugin, read 2026-12-03). Legend-State v3 is still marked beta there, so the app pins its version and uses only the observable core.

### API: route handlers over the same domain cores

1. **One owner per rule.** A domain rule lives in a core function in `lib/<domain>/` that takes a resolved `ActionContext`, as `recordTimeTransition` in `lib/time-tracking/transition-core.ts` already does. The web's Server Action and the phone's route handler are thin adapters: parse, resolve the caller, call the core, map the result. Neither holds a rule. A Tier 2 check fails when a handler under `app/api/field-sync/` imports a Supabase client or a `'use server'` module instead of a core.
2. **Reads.** `GET /api/field-sync/v1/<resource>`, JSON with `ETag`, private and `no-store`, each read limited as its web page is. The first release needs: today (exists), a job's work pack, the person's own time and Zeitkonto, the material catalog of the organization, a job's documents as short-lived signed URLs, and an upload URL for a photo.
3. **Writes.** New operation kinds join `v1` with their client handling: a correction request, a material booking, a signature, a photo registration. A kind the server does not name stays `invalid`, so an old server never half-accepts a new client.
4. **Organization.** A native request names its organization in the `X-WerkFlow-Organization` header. It is a hint with the cookie's rule: the server selects among the caller's current memberships and falls back to the first, never trusts it. Today a bearer request carries no cookie and always gets the first membership, and the `organizationId` hint of `today` and of the envelope only refuses a mismatch, so a person in two organizations could never reach the second from the app. The header selects, as the cookie does; the envelope's and `today`'s hints keep refusing a mismatch with the selected one.
5. **Boundary tests.** Each handler gets the boundary test that security.md asks for, with a foreign organization's id and a lower role, on the real handler with a bearer token.

### Auth on the phone

The re-evaluation that 0001 asked for keeps Supabase Auth. Nothing about the phone's sessions argues against it, and moving providers would add a second migration to the app's first release.

- **Session.** `supabase-js` with PKCE, its session in `expo-secure-store` (Android Keystore, later iOS Keychain). Expo sets no size limit but some iOS versions refuse values over about 2 KB (docs.expo.dev SecureStore, SDK 58), so the session goes through Supabase's `LargeSecureStore` pattern: an AES key in SecureStore, the encrypted session beside it (supabase.com/docs/reference/javascript/initializing, read 2026-12-03). The client refreshes only while the app is in the foreground (`startAutoRefresh` on `AppState` active, as Supabase's React Native quickstart does).
- **Requests.** Each call sends `Authorization: Bearer <access token>`. The server verifies it with Auth (`identifyFieldSyncCaller`) and loads the membership on every request, so a removed or suspended member is refused at the next request, whatever the token's lifetime.
- **Accounts stay on the web.** The app only signs in. Accepting an invitation, setting the first password and resetting a password happen in the browser; the app opens the web page. This keeps account creation out of the app (see "Store distribution") and needs no App Links in the first release.
- **Sign-out and revocation.** A sign-out first sends, then names what stays unsent and asks, as in 0010. A refusal for a missing membership (`forbidden` on the whole request) wipes the day snapshot and marks drafts „Kein Zugriff mehr“, with the 0010 limits. Unsent time events stay visible to their person until resolved or deleted.

### A shared phone

An SHK company may give each field worker a phone and share an on-call phone (Bereitschaftshandy) that changes hands at each handover. The app is built for the shared case:

- **„Gerät übergeben“.** One action on the profile screen ends the session for a handover. It first sends, then names what stays unsent, then signs out and wipes the day snapshot, as a sign-out does under 0010. The next person signs in with their own account; the app never switches people without a sign-in.
- **Unsent work stays with its person.** Every stored row names its person and organization, and a reader gets only the signed-in person's rows. The envelope names no person, so the server attributes an operation to the caller: another person's session can never send it. When work stays unsent at a handover, the screen says that it is sent only when that person signs in on this phone again, and offers to wait for signal first.
- **Seven days.** An unsent event or draft follows the 0010 limits: after 7 days it shows „Nicht übertragen“, and its person sees it at their next sign-in on that phone.
- **No shortcuts.** No PIN switch between saved accounts and no „angemeldet bleiben“ for several people. Each would keep a second person's session on a phone someone else holds.

### Local data on a lost phone

- The SQLite file is encrypted with SQLCipher. Its key is created on the device and kept in the Keystore entry of `expo-secure-store`, never in the bundle. `useSQLCipher` needs a native build, and a binary without SQLCipher ignores the key silently and writes plain text; the store reads `PRAGMA cipher_version` first and refuses to open without it (docs.expo.dev SQLite, SDK 58, read 2026-12-03).
- The phone holds what 0010 allows: the person's own assignments for today, their unsent events and drafts, and the session. A thief with an unlocked phone and the app open sees that much. A lost phone is closed by the office removing or suspending access: the next request is refused and the app wipes. An issued access token stays valid until it expires ([revocation boundaries](../technical/security.md#revocation-boundaries)), but every request loads the membership again, so the token alone reaches nothing.
- No secret ships in the bundle. Every `EXPO_PUBLIC_*` value is public; only the Supabase URL and its publishable key go there. Signing keys stay with Play App Signing and EAS.

### Background work

JavaScript does not run reliably in the background, and manufacturers' battery savers stop what does. `expo-background-task` runs JavaScript through WorkManager at most every 15 minutes, at the system's choice, and `expo-background-fetch` is deprecated (docs.expo.dev, SDK 58, read 2026-12-03). So:

- Sending runs on the 0010 triggers: app start, return to the foreground, the network coming back, „Jetzt senden“, and each new action.
- A photo upload the person started continues as a native background transfer: `expo-file-system`'s upload task runs in a background session, and its answer reaches JavaScript when the app is next in the foreground. It needs no foreground service, which apps targeting API 35 or later may run for `dataSync` six hours a day at most (developer.android.com, Android 15 behavior changes, read 2026-12-03). The registration of the uploaded photo is an operation, sent on the next trigger.
- The app never promises that work sends while closed. The screen says what waits.

### Dictation

Dictation (werk-flow/werkflow-planning#494) uses the phone's own speech engine first, so no audio leaves the phone and no processor is added.

- Android's `createOnDeviceSpeechRecognizer` and later iOS's on-device recognition, through the community module `expo-speech-recognition` (release v58.0.2, 2026-11-29). Android does not promise a German on-device model on every phone, and `EXTRA_PREFER_OFFLINE` "may have no effect" (developer.android.com, `RecognizerIntent`), so the app checks for the German model, offers its download, and shows dictation as unavailable without it rather than falling back to the network.
- Whisper on the device (`whisper.rn`) is the fallback only if field tests show the OS engine fails SHK vocabulary. A German-capable model is large: base 142 MiB, small 466 MiB (whisper.cpp model table). It would download over Wi-Fi on request and never ship in the app.

### Monorepo

The target is the owner's layout. Bun workspaces hold it: `apps/web` (today's Next.js app), `apps/mobile` (Expo), `packages/*`. Expo supports Bun workspaces with automatic Metro configuration since SDK 52 and isolated dependencies since SDK 54; some React Native libraries still need hoisting (docs.expo.dev/guides/monorepos, modified 2026-11-17). The first PR proves the layout with a development build before any feature work. The app starts on SDK 58 with React Native 0.88 and the New Architecture.

- **Packages.** `packages/contracts` (envelope, outcomes, payload schemas, the read shapes), `packages/domain` (pure rules for time, money and dates, `lib/date-time/berlin.ts` first), `packages/copy` (German failure sentences such as `lib/action-messages.ts`), `packages/database-types` (`database.types.ts`), `packages/design-tokens`. A package never imports from an app. `supabase/` stays at the root.
- **One React.** The Expo SDK pins React and React Native. The web app follows the SDK's React version, so the workspaces resolve one copy; a mismatch breaks the app at start. T3 Code holds web and mobile on one React the same way (`pnpm-workspace.yaml` catalog, read 2026-12-03).
- **Two steps.** First, a PR adds the workspaces, `packages/*` and `apps/mobile` while the web app stays at the root, and moves the shared modules into packages. Mobile work starts on that. Second, one scripted PR moves the web app to `apps/web`.
- **The move PR.** A script does the `git mv` and rewrites every path reference, and its tests prove that no reference names an old path. On 2026-12-03 about 1,700 references named root paths outside the moved code: 910 in `lib/testing/selection` (the coverage map), 278 in `docs/`, 147 in `eslint.config.mjs`, 142 in the skills, 113 in `scripts/`, 78 in `eslint-rules/`. Hooks, `docs:check`, `check:changed`, `.t3/setup-done` and `scripts/setup-worktree.ts` move with it. The PR lands in a window with no other open PR; every later branch rebases with the same script. Because it changes paths `AGENTS.md` names, the owner merges it.
- **Vercel.** `vercel.json` moves to `apps/web`, with `bun install --filter` for its workspace (vercel.com/docs/monorepos, read 2026-12-03). The one Vercel project serves staging through the API and PROD through Git, so the project's Root Directory cannot switch for both at once. The staging deploy passes `projectSettings.rootDirectory` per deployment (the create-deployment API accepts it). The project setting flips when the first release after the move ships, and a rollback across the move passes the old root.

### Release and versions

- **Two apps.** A staging app (own application id, talks to DEV) on Google Play's internal testing track, and the production app (talks to PROD). Each build profile sets its id and backend through `APP_VARIANT` in `app.config.ts`, as T3 Code does (`pingdotgg/t3code`, `apps/mobile/app.config.ts`, read 2026-12-03).
- **Runtime version.** The `fingerprint` policy: an over-the-air update reaches only builds with the same native fingerprint, computed by `@expo/fingerprint` (docs.expo.dev/eas-update/runtime-versions, modified 2026-11-02). CI computes it on the same OS and package manager as the build, because T3 Code found that a macOS fingerprint differs from the Linux build's.
- **Fingerprint check.** A PR job computes the Android fingerprint of the PR and of its base and labels a change „Native Change“. Such PRs merge as a batch right before a store build, so `main` stays shippable over the air in between. T3 Code's `mobile-fingerprint-check.yml` and `mobile-fingerprint-label.yml` are the model: the check runs PR code with a read-only token, a trusted workflow sets the label.
- **Store build.** For a new native module, permission or SDK. Built from CI on Linux, never a laptop, submitted to the internal track, promoted with a staged rollout.
- **Over the air.** For JavaScript, copy and images. Each merge to `main` publishes an update to the staging app's channel; the weekly `release` publishes to production with a staged rollout and can roll back (`eas update --rollout-percentage`, `eas update:rollback`; docs.expo.dev/eas-update/rollouts and rollbacks, modified 2026-11-02). The update downloads in the background and applies at the next start, without the user.
- **Minimum version.** Every request carries the app's version. The server answers `426` with `outcome: retry, code: update_required` below a minimum it holds as one value, and the app then blocks with an update screen. The first store build already knows that code: 0010 counts an unknown code with a 4xx status as `rejected`, so a build without it would park its work instead of asking for the update. The version travels in an `X-WerkFlow-App-Version` header. The server keeps every published API version working until no supported build sends it; expand-only migrations already help.
- **Yearly SDK upgrade.** Google raises the target API level each year: since 2026-08-31, new apps and updates target Android 16, API 36 (support.google.com/googleplay/android-developer/answer/11926878, read 2026-12-03). One Expo SDK upgrade a year at least, before each August.

### Testing on devices

netcup has no hardware virtualization, and CI must depend on neither the Mac nor a chat.

- **Unit and contract tests** run in CI like today's, on the shared packages and the mobile store.
- **Android end to end.** Maestro flows run on an Android emulator in CI. Boat sandboxes have `/dev/kvm` and boot an Android 14 emulator in 20 to 30 seconds, and Boat serves GitHub Actions jobs under `runs-on: boat…` labels (docs.boat.dev/machines/virtualization, read 2026-12-03). GitHub's own Linux runners have KVM for the emulator too (GitHub changelog 2024-04-02), at US$0.006 a minute for a 2-core runner in a private repository (docs.github.com, runner pricing, read 2026-12-03). The Maestro CLI is free under Apache 2.0; Maestro Cloud (US$250 per device a month) is not needed. The job builds the app locally (`eas build --local`), as T3 Code's workflows do, so CI spends no EAS build credits.
- **Agents.** A thread drives the emulator on a Boat machine or a real phone on a workstation through T3 Code's Device panel, whose local host lists phones over `adb` and Android Studio's emulators. Expo's hosted simulators bill per session and need an Expo token; they cost US$0.10 a minute and stay unused until iOS (expo.dev/pricing, read 2026-12-03). EAS Workflows' Maestro job is still alpha (docs.expo.dev/eas/workflows/pre-packaged-jobs, modified 2026-11-18).
- **iOS, later.** Maestro on an iOS simulator in EAS Workflows or a macOS runner, decided with the App Store release.

### Design system

- **Tokens once.** Colors, radii, spacing and type live in `packages/design-tokens`; the web's Tailwind theme and the app's styles both read them. The app styles with uniwind (Tailwind v4 classes in React Native, MIT, the free core; uniwind.dev, read 2026-12-03), as T3 Code does, so a class name means the same on both surfaces. NativeWind v5 is a release candidate its docs call not ready for production (nativewind.dev/v5).
- **A mobile registry.** `apps/mobile/components/ui/` holds the native controls: buttons, inputs, lists (LegendList), sheets, the date and time pickers of the platform. The Tier 1 and Tier 2 rules of `components/ui/` apply in kind: lint refuses a raw `Pressable` or `TextInput` outside the registry and a hard-coded color.
- **Native patterns, not copied screens.** The Android back button, bottom sheets, large touch targets for gloves, contrast in sunlight, font scaling, German screen reader labels. The `werkflow-design` skill gains a mobile section with these rules when the first screen is built.

### Store distribution

- **Google Play, public listing, an organization account where Google accepts one.** The 12-tester closed test applies to personal accounts created after 2023-11-13: Google's registration guide marks that step "Personal accounts only" (support.google.com/googleplay/android-developer/answer/6112435 and answer/14151465, read 2026-12-03). An organization account needs a D-U-N-S number, free, which Google says can take up to 30 days (answer/13628312). The fee is US$25 once.
- **Who holds the accounts.** The owner decides the holder (#688). The facts that decide it, read 2026-12-03:
  - *Google.* An organization account is for "an organization or business" (answer/13634885); for Germany Google accepts a commercial register extract, a trade licence (Gewerbeschein) or a VAT registration certificate (answer/15633622), and D&B assigns D-U-N-S numbers to Einzelunternehmen too. No Google page says whether a sole proprietor passes organization verification. If Google refuses it, a personal account runs the closed test with 12 testers for 14 days, which a beta customer's field workers can be.
  - *A Workspace address.* Its admin must have Google Play Console switched on under Apps, Additional Google services (knowledge.workspace.google.com, updated 2026-11-16).
  - *A later UG or GmbH.* A verified personal account can change to an organization account in place (answer/16260648). An organization account can hand its ownership to a user of another organization (answer/16909862). Otherwise an app transfer moves users, ratings, reviews and statistics to a new account, with both registration transaction ids (answer/6230247).
  - *Apple.* A sole proprietor must enroll as an individual, with their own name as the seller (developer.apple.com, program enrollment). Apple later changes an individual membership to an organization on request, with the D-U-N-S number, or an app transfer keeps the bundle id, ratings and reviews once a version is released (App Store Connect Help, app transfer).
- **Managed Google Play private apps** need the customer to run Android Enterprise with an EMM, and a private app cannot be public under the same package (support.google.com/googleplay/work/answer/9495634). Most SHK businesses have no EMM, so the public listing is the default; a private app is an option per customer later.
- **The app sells nothing.** No subscribe, upgrade or Stripe link in the app, so Play Billing and Apple's in-app purchase rules do not apply.
- **Account deletion.** Google's rule applies "if your app allows users to create an account from within your app", which includes finishing an account's creation there (answer/10144311, answer/13327111). Apple's 5.1.1(v) applies to apps that "support account creation". Because invitations and passwords stay on the web, the app creates no account. It still has a „Konto löschen“ entry that opens the web page where a person asks for deletion: Google asks every developer the Data safety deletion questions, and the entry costs one link. Deletion keeps the time and money records the employer must retain, which both stores allow when disclosed.
- **EU trader status.** Both stores show a trader's address, phone and email to EU users; Google requires the declaration from existing accounts by 2027-02-01 (answer/17594752). The owner chooses the contact (#688, Owner queue).
- **Apple, later.** A public App Store listing. Custom Apps need each customer in Apple Business Manager; unlisted distribution still passes App Review and suits a link-only rollout (developer.apple.com/support/unlisted-app-distribution, read 2026-12-03).

### Costs

Prices read on 2026-12-03, in US dollars before VAT. Each is an owner decision under #688's Owner queue.

| Item | Price | Source |
| --- | --- | --- |
| Google Play developer account | 25 once | Play Console Help, answer 6112435 |
| Apple Developer Program (later) | 99 a year | developer.apple.com, program enrollment |
| Expo plan | Free: 15 Android builds a month, 1,000 update users. Starter: 19 a month plus usage, 3,000 update users. Production: 199 a month, 50,000 update users | expo.dev/pricing |
| Android emulator tests in CI | Boat or GitHub runner minutes; about 0.006 a minute on GitHub | docs.github.com, runner pricing |
| Crash reporting (if chosen) | Sentry Developer free, Team 29 a month | sentry.io/pricing |

An update user is an installation that downloads an update in the month. Builds run locally in CI, so build credits matter only for iOS later. Free covers the staging app and a beta; Starter becomes needed once more than 1,000 installations take updates in a month.

### Parity: surfaces and the Tier 2 check

Every feature spec gets a **Surfaces** table in its Current Product Baseline:

| Surface | Value |
| --- | --- |
| Web desktop | `required`, `optional` or `n/a` |
| Web phone | `required`, `optional` or `n/a` |
| Android | `required`, `optional` or `n/a` |
| iOS | `required`, `optional` or `n/a` |
| Offline | `yes` or `no` |

The check, a unit test under `lib/conventions/`:

1. It parses each table under `docs/features/` and fails on a missing table, a missing row or an unknown value.
2. For each flow id of the [user flow catalog](../product/user-flow-catalog.md) that a spec marks `Android: required`, it fails unless a screen under `apps/mobile/app/` names the flow id and a Maestro flow under `apps/mobile/e2e/` names it too.
3. `Offline: yes` requires an operation kind in `v1` or a read the device stores.

iOS rows are written now and enforced from the App Store release. The `AGENTS.md` change ("Hit every surface" gains Android and iOS) comes with the epic and is the owner's merge.

### Push notifications

Push adds Google's FCM, later Apple's APNs, as a processor, so it waits for the owner (#688, Owner queue); the first release works without it. When it comes, the server sends through FCM directly, never through Expo's push service, so no second processor joins. A notification says only that something changed and carries no name; the app loads the content through its own API. The server deletes a device's token at sign-out and at a handover. The legal register holds the reasoning (werk-flow/werkflow-planning `ops/legal/lawyer-questions.md`, LQ-62).

### Crash reporting

Crash reports carry device data and can carry personal data, so the processor is the owner's choice (#688, Owner queue). The recommendation is Sentry with its EU region (event data in Frankfurt; organization metadata can stay in the US), the free Developer plan to start (docs.sentry.io data storage location; sentry.io/pricing; read 2026-12-03). Until then the app reports failures through the field sync outcome codes and `logError` on the server, and ships no crash SDK.

## Consequences

- E7 (werk-flow/werkflow-planning#22) plans its offline scope on this record. The web's phone view keeps its offline flows for iPhone users until the App Store release.
- `resolveActiveContextForUser` takes an organization hint from a header.
- Each feature spec gains a Surfaces table when the mobile epic starts.

## Rejected alternatives

- **PowerSync and Legend-State's Supabase sync.** Above.
- **A managed identity provider for the app.** No session need of the phone fails on Supabase Auth.
- **Accepting invitations in the app.** It would make the app create accounts under both stores' rules, and needs App Links in the first release.
- **EAS cloud builds for every PR.** Local builds in CI cost no build credits and keep the fingerprint computed where the build runs.
- **Moving the web app first.** The scripted move blocks every open PR for a day; the packages and the mobile app do not need it to start.

## Revisit triggers

- Field research shows workers need more than today's assignments offline: revisit the read side, still without a second authorization layer.
- Field research shows most field workers carry iPhones: bring the App Store forward.
- A store changes its account deletion rule to cover sign-in-only apps.
- Expo or Bun drops support for the workspace layout.

## Amendment 2026-12-03: iOS and Android are equal from the first commit

The owner decided on 2026-12-03 (werk-flow/werkflow-planning#688) that the app is developed, designed, tested, checked, reviewed and built for iOS and Android from its first commit, and feels native on each. Only the App Store publication comes later; Google Play publishes first. Where the accepted text above says "later" or "from the App Store release" for anything but publication, this section wins.

### CI on every mobile PR

A mobile PR is one whose diff touches `apps/mobile/` or `packages/`. Each runs, and `Check` waits for all of them:

1. **Type check and unit tests for both platforms.** The type check runs once with the iOS and once with the Android module suffixes, so a `.ios.tsx` or `.android.tsx` file is checked on its platform.
2. **Android.** A local build of the app (`eas build --local`), the emulator and the Maestro flows, on a Linux runner with KVM.
3. **iOS.** A simulator build of the app and the Maestro flows on an iOS simulator, on a macOS runner. A simulator build needs no signing and no Apple account, so iOS CI works before the paid membership exists.

Where they run, read 2026-12-03:

| Option | Price for this public repository | Limits |
| --- | --- | --- |
| GitHub standard runners | Free: "Standard GitHub-hosted runners in public repositories" do not count against any allowance (docs.github.com, GitHub Actions billing) | Linux: 4 vCPU, 16 GB, KVM for the Android emulator. macOS: `macos-26` on M1, 3 cores, 7 GB. At most 5 macOS jobs at once on the Free, Pro and Team plans (docs.github.com, Actions limits) |
| GitHub larger runners | Billed even for public repositories | Only if a standard macOS runner proves too slow |
| EAS Workflows | Linux with nested virtualization US$0.020 a minute, macOS medium US$0.075; build jobs extra; its Maestro job is alpha | (expo.dev/pricing, docs.expo.dev pre-packaged jobs) |
| Expo hosted simulators | US$0.10 a minute | For agents, not CI (expo.dev/pricing) |
| Boat | Per second of sandbox time | Linux only, no macOS (docs.boat.dev) |

The choice is GitHub's standard runners for both platforms: they cost nothing here, they run in the existing `ci.yml` world, and CI never depends on the owner's Mac. Boat stays for agents' Android emulators. The first CI child measures the iOS simulator build on the 7 GB macOS runner; a larger runner or EAS Workflows comes only with that measurement and an owner decision on the cost. A PR from a fork gets no secrets, and neither job needs one.

### Fingerprint check

The check computes the iOS and the Android fingerprint of the PR and of its base, each on the OS that builds it: Android on Linux, iOS on macOS. A change on either platform sets „Native Change“, and the job summary names the platform and the changed sources.

### Surfaces from the start

The Surfaces table's iOS rows are enforced from the first mobile screen, like Android's. The Tier 2 parity check counts `iOS: required` as it counts `Android: required`: a screen that names the flow id and a Maestro flow that names it and runs on the iOS simulator in CI.

### Testing on iOS by hand

- **The iOS simulator** on the owner's Mac through T3 Code's Device panel, for agents and the owner. A convenience only: no check depends on it.
- **The owner's own iPhone.** A free Apple account signs a development build for up to 3 registered devices, and its provisioning profile expires after 7 days, so the build is reinstalled weekly (developer.apple.com/support/compare-memberships, read 2026-12-03). Push notifications and TestFlight need the paid membership.
- **TestFlight for a beta customer's iPhone users** needs the Apple Developer Program, US$99 a year. Its timing and holder are the owner's decision (#688, Owner queue).

### iOS work in the first children

- **Session.** The session lives in the iOS Keychain through `expo-secure-store`, with an accessibility class that keeps it on this device and out of backups.
- **Links.** Universal Links stay out of the first release, like App Links: invitations and password resets stay on the web.
- **Background upload.** A photo upload continues in an iOS background `URLSession` through `expo-file-system`'s background session, and its answer reaches JavaScript at the next foreground.
- **Dictation.** The app checks the German on-device model on iOS too (`supportsOnDeviceRecognition`, and on iOS 26 the SpeechAnalyzer model) and never falls back to network recognition.
- **Look and gestures.** Each platform gets its own patterns from the shared registry: on iOS the native stack with swipe back from anywhere on the screen, iOS sheets and large titles; on Android the back button and Material patterns. A screen never copies the other platform's look.

The revisit trigger "Field research shows most field workers carry iPhones: bring the App Store forward" now concerns publication only.

## Amendment 2026-12-03: what an external review of the plan changed

An external review of the mobile plan (werk-flow/werkflow-planning#688) found gaps; the mobile epic's lead decided each finding (werk-flow/werkflow-planning#692). Where the text above disagrees, this section wins.

### Writes: operations where offline needs them

Recorded time, site evidence (report, photos, signature) and material bookings stay v1 operations, online or offline, so each keeps one replay path. A change that only ever happens online, such as a profile or a setting, may use a plain v1 route handler over the same domain core. The rule "every native write is an operation" in "Offline sync" item 4 is narrowed to this.

### A shared phone: each send is bound to its person

The envelope naming no person does not by itself stop another person's session from sending an operation: the server attributes it to whoever holds the bearer token. So:

- Every stored operation carries its person, organization and a session generation. Before each call, the app checks them against the live session and never sends with a newer session's token, as the web outbox's holder check does (`lib/field-sync/device/time-outbox-send.ts`). A response for an ended session never reaches the next person's screen. Transfers stop before a handover completes.
- The v1 envelope gains an optional actor hint, which the server refuses on a mismatch with the caller, as it refuses a mismatched organization hint. Older clients omit it.
- Signing in needs the network, so the next person at a handover needs signal. The handover screen says so; the app promises no offline account switch.

### Photos on the device

SQLCipher encrypts the database, not files. A photo is copied into app-private storage before the screen says it is saved: on iOS under an explicit file-protection class, the strongest one that still lets the background upload run; on Android in app-internal storage only. Photos are excluded from backups, verified on the built binary. Every copy (source, thumbnail, temporary upload file) is deleted once the server accepted the photo. A handover or sign-out never deletes an unsent photo: it stays bound to its person. A row whose file is missing fails visibly. The photo bytes rely on the phone's own storage encryption; app-level encryption would need a decrypted copy for each background upload and comes back only if a threat appears that the phone's encryption does not cover.

A restore without the Keystore key on Android, or a reinstall with a surviving Keychain entry on iOS, fails visibly. The app never replaces an unreadable store with an empty one.

### Background upload is reconciled, not trusted

The upload's identity, its immutable object key, the file and the registration state are stored before the upload starts. At the next foreground the app asks the server whether an uncertain upload arrived, renews the upload URL for the same key when it expired, and registers the photo once. Registration is idempotent by object key.

### The signature names the report revision

The customer's signature is captured offline and stored before success. Its operation names the report revision the customer saw; a replay after the office changed the report is a `conflict`. Editing signed content drops the signature and asks for a new one.

### What the phone keeps offline

The 0010 day rule holds, with one exception: an Einsatz the person is clocked in on keeps its work pack past Berlin midnight until its event chain closes, for at most 24 hours. Material offline is the Einsatz's planned articles plus the person's recently used ones; the full catalog is searched online. Documents open online only in the first release. The work pack states whether it is complete and when the server confirmed it.

### Local store versions and over-the-air rollback

A JavaScript-only update can change the local store without changing the native fingerprint, and a rollback then runs older code on it. So local schema changes are additive and stay readable by the older code of the same runtime, and queued payload versions stay readable until they are sent. A change that cannot hold this is a fingerprint source, so it needs a new runtime and a store build. An update applies only at the next cold start, never during a save, a signature or a recording.

### Versions and builds

Requests carry the platform (`X-WerkFlow-App-Platform`), the app version and the build number; the over-the-air update id travels for diagnosis only. The minimum version is per platform and is raised only after its replacement reaches every affected user. A blocked app still shows the work it keeps, its status and help. The gate is compatibility, never authorization: a request without the headers passes.

Each build and update records its platform, variant, environment and runtime. Staging is rebuilt when its runtime changes and can never reach PROD or take a production update. Android `versionCode` and iOS build numbers only rise. Server deployment, store promotion and over-the-air publication name one verified commit, through the weekday `release` workflow.

### Builds in CI without an account

Expo's local build (`eas build --local`) needs an Expo login even though it compiles locally. CI therefore builds with `expo prebuild` and Gradle for Android and an unsigned simulator `xcodebuild` for iOS, and uses EAS only once its account exists for the release lanes. This replaces `eas build --local` in "Testing on devices" and in the first amendment's CI list. A CI check fails on an app permission outside a list kept in the repository. The fingerprint check uses a configuration that adds the sources Expo's default misses.

### Parity reads a field-flow map

The Tier 2 check reads one small map from each field flow id to its platforms and its Maestro flow, and checks that CI ran that flow on each platform with at least one assertion. The Surfaces tables stay in each spec as summaries; the check no longer derives requirements from a whole feature spec, which mixes office and field flows.

### Store compliance

"The app sells nothing" is not on its own why Apple's purchase rules do not apply; the basis is guideline 3.1.3(c), apps for organizations' own staff. The encryption export answer is made again for the built binary, which uses SQLCipher and an encrypted session, not "HTTPS only". Each release checks the built binary's permissions, privacy manifest and required-reason APIs, and data safety answers. Over-the-air updates stay within the reviewed purpose of the app. „Konto löschen“ reaches a working request page, and Impressum and Datenschutz are linked before sign-in too.

### Lean libraries

Legend-State is added only when a screen needs observable state the store cannot give, and never persists the rows the store holds. Skia is added only if native drawing fails for the signature. A keyboard library, FlashList and Whisper stay out until a test shows the stock behavior fails. PowerSync stays rejected; besides the upload queue it also syncs reads, which this app's bounded read set does not need.

### Costs

Expo's Free plan also caps update bandwidth at 100 GiB a month and includes 15 iOS builds (expo.dev/pricing, read 2026-12-03). The release lanes measure update size against that before anything is bought.

### Design

The visual design follows the web app's UI and UX overhaul. Decided now, because it is costly to change later: three root destinations (Heute, Zeit, Mehr) with an Einsatz stack, typed routes, platform adapters in the registry, semantic color roles with each platform's own type scale and text scaling, and a save result that tells „Auf diesem Gerät gespeichert“ apart from „Übertragen“.

### The move to `apps/web`

The move waits for a suitable window and no longer gates shipping the app.

## Amendment 2026-12-22: one look on Android and iPhone

On 2026-12-22 the owner chose between three directions for the app's look (werk-flow/werkflow-planning#1077) and picked the web app's own: the dark bar with the raised round clock button, the header with its title on the left, WerkFlow's fonts and colors, the same on both phones. This replaces "Look and gestures" of the first amendment where it names Material patterns, large titles and a look of its own per platform, and the three root destinations of "Design" as entries of the bar.

- **The look is WerkFlow's.** Material patterns, large iOS titles and each platform's own tab bar no longer apply. We build and maintain the bar and the header ourselves, and they take more room than the platform's.
- **The behavior stays the phone's.** Every view is native, never a web view. The back button, back gesture, swipe back, keyboard, sheets, permission dialogs and screen reader are the platform's own.
- **The bar.** Heute stands on the left, the clock in the middle and Mehr on the right. The clock takes the place of a „Zeit“ entry, so it is one tap away on every screen. Kalender and Aufgaben join beside the clock with their first screen: an entry without a screen misleads.
- **Android's lower edge.** A phone shows three buttons or one gesture line there. The bar fits both, and the shell flow runs in both.

## Amendment 2026-12-24: what binds an unsent time event to its person

Decided for werk-flow/werkflow-planning#700, with the phone's time outbox. It replaces the session generation in the first point of [a shared phone](#a-shared-phone-each-send-is-bound-to-its-person) for time events.

- **No stored generation.** A generation lives in the memory of one app run and is new after each start, so a stored one would match no session after a restart. A send bound to it would hold back the person's own events, and one that ignored it would check nothing.
- **Three guards instead.** The app reads only rows of the live session's person and organization. The API client sends a request only while the session it was made for lives, and drops an answer that comes later. The envelope names the person (`actorUserId`), and the server refuses it under anybody else's token. Each guard has a test that fails without it.
- **A network that returns.** The app sends at its start, at each return, after a confirmed check and when the phone reports a network again. `expo-network` reports it. It brings two Android permissions that ask the person nothing: the app holds `ACCESS_NETWORK_STATE` and blocks `ACCESS_WIFI_STATE`, which only the package's manifest names.
- **A wrong clock over a sleep.** `performance.now()` stands still on both platforms while the phone sleeps. So a `device_clock_wrong` counts as a slow connection once the person left the app during the send, and the event is sent again.
- **Not detected.** A phone whose clock was wrong at the tap and right at the send stays undetected, as in decision 0010. Comparing the clock with `performance.now()` cannot tell a clock set forward from a phone that slept, and the clock that runs through a sleep needs a native module.

## Amendment 2026-12-26: test the iPhone nightly

The owner moved the iPhone job out of the merge queue. It runs every night on `main`. Android stays in the queue (werk-flow/werkflow-planning#1274).

From 24 to 26 December, the iPhone job ran in 47 of 435 completed queue runs and failed 7 times. The simulator or its driver caused 4 failures. Two remain unexplained. The nightly also caught the one app fault, already on `main`. We know of no case where the job blocked a fault introduced by the PR.

An iPhone-only fault can now stay on `main` for up to a day. Revisit this decision before the first release to customers.

## Amendment 2026-12-25: leaving with unsent time

Decided for werk-flow/werkflow-planning#700. Sign-out, handover and a change of organization first say what is not sent yet. The question opens without waiting for the send, so a send that hangs never hides „Abbrechen“. This replaces the order “first sends, then names what stays unsent” in [Auth on the phone](#auth-on-the-phone) and [A shared phone](#a-shared-phone). The person may send it, stay, or leave it. What they leave stays on the phone, and the app sends it once they sign in there again and work in its organization. The app does not offer to discard it there: a tap is recorded work, and a hurried handover is a bad moment to delete it. The sign-in says that unsent time waits, without a name.

**An exception to the deletion at a sign-out.** [Decision 0010](0010-offline-field-sync-contract.md#device-data) deletes the stored day at a sign-out and at a change of organization. In a store that is damaged, the day stays on the phone, encrypted, with its key and without a time limit, until a person taps „Löschen und neu anfangen“. Deleting it would delete the whole store, in which unsent work may lie, and the app shows nobody anything of it.

## Amendment 2026-12-24: the phone's clock

Decided for werk-flow/werkflow-planning#700. The raised button opens the clock as a sheet over the open screen, as on the web. Both apps take the actions, their words and their order from `@werkflow/copy/clock-actions`, and what the clock shows from `@werkflow/domain/shown-clock-rule`. The phone differs in five points:

- **Every tap goes through the outbox**, with signal too: the phone stores it, then sends it. So behind time that stopped, a new tap waits until its person settles the stop, and every screen says that time stopped. The web records such a tap online beside the stop.
- **A wrong phone clock takes no tap with signal.** The server refuses such a tap, and it would then block every later one until its person deletes it. So the actions, the job picker, „Erneut versuchen“ for a tap that is not saved, and „Erfassung beenden“ before a sign-out wait until an answer of the server finds the clock right. The app asks at each return, so setting the clock right needs no further tap. Without signal they stay live, because the phone cannot learn that its clock was set right. The web records a tap with signal by the server's time.
- **The last clock stays on the phone**, so a start without signal shows it and goes on from it. With bad signal the buttons wait at most 3 seconds for the server's clock.
- **A sign-out never ends the clock by itself.** The web ends the session at the sign-out. The phone asks first and offers „Erfassung beenden“, because a phone that changes hands signs its person out in the middle of a shift. A tap that the phone's store did not take lives only in the open app, so the phone asks about it too before a sign-out, a handover or a change of organization.
- **What needs a list or a form stays on the web for now**: a job outside today's visits, the rarer activities, a `Zeitkorrektur` and an unusually long session. The phone opens the browser for the last two.

## Amendment 2026-12-24: an app the server no longer answers

Decided for werk-flow/werkflow-planning#701. It adds the app's side to "Minimum version" and to [Release and versions](#release-and-versions).

- **The block is the app's, not the person's.** Any answer with the whole `update_required` verdict and status 426 closes the app, and a 426 without it, as from a proxy, does not. The block outlives a sign-out, so a phone that changes hands stays closed for the next person too. While it holds, only the read of `/me` goes out, at each return to the app and when the network returns. Its yes opens the app without a restart and sends what waited.
- **The phone does not remember it over a restart.** Without signal nobody can update, so a remembered block would only stop the person from recording their time. A new version must not start blocked either. With signal, the first answer closes the app again.
- **What stays.** The session, the day and the unsent time stay as they are. The update screen shows the unsent time with its state. A person may still delete a time the server refused, save a tap the phone's store did not take, and sign out. No step that needs the server is offered, and the clock takes no tap.
- **Recording in the browser** is offered only while none of the person's own time waits on the phone. Time recorded beside it would make the server refuse what the phone holds.
- **The store's page.** Each variant names its page per platform, or none. Without a page, the screen tells the person to ask their office for the new version.
- **The version** comes from the configuration embedded in the build. An over-the-air update brings its own configuration, so once updates exist, the build number must come from the installed app (werk-flow/werkflow-planning#705).

## Amendment 2026-12-28: staging phone updates follow the web deploy

Merges apply migrations but can leave the old server running. To keep the phone from sending work the server cannot read, only a successful staging deploy starts an update of that same commit. A phone failure has its own alert and leaves the web deploy in place.

The export runs without a secret. The publishing job needs the Expo robot token and runs the pinned EAS CLI against the checked export. That CLI and its dependencies can read the token. The staging environment limits access to `main`, and [channel protection](../technical/phone-setup.md#staging-updates) keeps the staging robot off the customer channel.

## Amendment 2026-12-24: photos and other operations on their way to the server

Decided for werk-flow/werkflow-planning#703. It replaces what "Background work" and [Background upload is reconciled, not trusted](#background-upload-is-reconciled-not-trusted) say about Android, and adds how the phone sends what is not time.

- **Only the iPhone uploads in the background.** There `expo-file-system` hands a transfer to a background `URLSession`, which goes on while the app is suspended or was ended by the system. A force quit cancels it (Apple, `URLSessionConfiguration.background(withIdentifier:)`, read 2026-12-24). On Android the same call is an ordinary request inside the app's process (`FileSystemUploadTask.kt`, 58.0.16). Android 14 and later freezes an app in the background after about 10 seconds and closes its connections (source.android.com, "Cached apps freezer", read 2026-12-24).
- **No service of our own on Android.** An upload that breaks off starts again from zero at the next trigger: a start, a return to the app or a network that is back. The person taps nothing for it. Neither phone promises that sending goes on with the app closed.
- **Reconciled on both phones.** The phone stores that bytes may have left before the transfer starts. While that is all it knows, it asks the server first, whatever ended the transfer. Each transfer gets a new address for the same document id, so the phone stores none.
- **A photo leaves the phone without its location.** The system picker may preserve EXIF or XMP. Expo ImageManipulator renders an upright JPEG from the pixels, including for HEIC. The phone keeps the colour profile, drops other metadata before storing it and refuses a failed conversion. The operation uses the time of the tap. Both the input and the result must fit the document limit.
- **One box for every operation that is not time.** Its operations go one by one and none waits for another, so a refused one holds nothing back. The time outbox stays a chain of its own. A report draft enters the box only once its photos are registered: the server refuses a draft with an unregistered photo as `invalid`, which no resend mends. An unregistered signature answers `retry` instead.
- **A refused photo stays on the phone** with the server's reason. The server deletes the bytes of a registration it refuses, so another try starts with the upload.
- **File protection on the iPhone.** The photo folder and each file in it carry `completeUntilFirstUserAuthentication` and are excluded from backups. `expo-file-system` can set neither, so a small module of the app does (`apps/mobile/modules/file-protection`). The next stronger class, `completeUnlessOpen`, does not let a closed file be opened again while the phone is locked (Apple, `FileProtectionType`, read 2026-12-24), which a transfer without the app may have to do. Apple names no class for background transfers.
- **Backups on Android.** `allowBackup="false"` alone still lets some manufacturers' phones transfer the files to another phone (developer.android.com, "Auto Backup", read 2026-12-24). The extraction rules of `expo-secure-store` close that, and the device job checks them on the built app.

## Amendment 2026-12-24: a report and its photos

- **A report holds its photos.** No photo leaves the phone before its person saved the report, so one they give up before that leaves nothing with the office. After it each photo goes by itself: those already sent stay in the job's documents, even when another one stops or the person deletes the report.
- **A report enters the box only after the server confirmed its person's access**, and after its photos are registered. From the box nobody takes it back to change it, so one saved without signal stays open to its person until the app can send it.
- **Leaving asks about reports and photos too.** Sign-out, handover and the start of a new store name each kind of unsent work.

## Amendment 2026-12-27: a visit's report goes last

Decided for werk-flow/werkflow-planning#730. It adds one exception to "none waits for another" in the box for operations that are not time.

- **It waits in front of the box.** The report of how a visit ended enters the box only once the phone holds no unsent time of its person, and no unsent Arbeitsnachweis, photo or material booking of its job. Otherwise the server would refuse „Erledigt“ for a clock whose end lies on the same phone. One database step looks at all of that and puts the report into the box.
- **All three outcomes wait.** A start of the clock that arrives after „Teilweise erledigt“ would open the job again and end the office's „Besuch prüfen“.
- **All time counts.** The time events are one chain, so any unsent one holds the report.
- **Something that stopped holds it too.** The Einsatz says what the report waits for, and its person settles that first.
- **A draft holds nothing.** An `Arbeitsnachweis` its person has not saved yet, and its photos, go only when that person decides. The server takes an `Arbeitsnachweis` after the job is complete too, because it checks the assignment and not the job's state. So the draft can follow the report.

## Amendment 2026-12-29: signing the temporary Android staging installer

Until Play internal testing is available, the owner can try staging on an Android phone. This is an exception to [the signing rule](#local-data-on-a-lost-phone). A separate GitHub Actions job signs the direct installer with the Android upload key from the `phone-staging` environment. The build job has no access to that key.

Play App Signing holds the key for installs from Play. The different signatures prevent an in-place update. Uninstalling erases local work, so the [switch to Play](../technical/phone-setup.md#switch-to-play-internal-testing) waits until every user's work has reached DEV.

## Amendment 2026-12-29: staging

“DEV” here means [staging](../technical/environments.md).

## Amendment 2026-12-30: the move PR follows the usual merge gate

No PR waits for the owner because of its files ([decision 0012](0012-pull-requests-ci-and-releases.md)). This withdraws the owner's merge of the PR that moves the web app to `apps/web`, and of the `AGENTS.md` change that adds Android and iOS. The move's window with no other open PR stays.

## Amendment 2026-12-30: the dictation engine is our own module

Decided for werk-flow/werkflow-planning#707. It replaces the engine in [Dictation](#dictation) and the dictation line of [iOS work in the first children](#ios-work-in-the-first-children). Whisper stays the fallback.

- **No package.** `expo-speech-recognition` shares one listener between all dictations and its events name none, so a late result of a cancelled dictation could land in the next field. On iPhone it also reports every supported language as installed. `apps/mobile/modules/dictation` gives each attempt its own recognizer and listener, and native code attaches the attempt's number. A new attempt never waits for the end of an old one.
- **Never the network.** Android uses only `createOnDeviceSpeechRecognizer`, from Android 13, where the app can also ask for the German model. The iPhone uses `SFSpeechRecognizer` with `requiresOnDeviceRecognition` before iOS 26 and `DictationTranscriber` from iOS 26. Without them there is no dictation. Android's reference already marks its call as deprecated in a coming version and names the general recognizer with `EXTRA_PREFER_OFFLINE` instead, which promises nothing (developer.android.com, `SpeechRecognizer`, read 2026-12-30). That replacement needs a new decision.
- **"Unclear" allows an attempt.** Before iOS 26 the phone says only that it is able to, never that German is there. From iOS 26, German that the system or another app loaded can still need this app's own installation request, which then ends at once (Apple, `AssetInventory`, read 2026-12-30). An attempt without a model fails with its own error. The state names its reason for a test build.
- **A model is loaded only on request.** Afterwards the app reads the state again, because neither phone's "scheduled" or "finished" proves that German is usable.
- **Sound stays in memory.** The module writes no file and logs no words. The microphone goes off at the end, on cancel, on an error or interruption, when the app leaves the screen and when the module ends. Words spoken before that may still arrive.
- **Permissions.** Before iOS 26 Apple asks for speech recognition besides the microphone, even when the sound stays on the phone. From iOS 26 the microphone is enough. The app asks before an attempt, never during one.

## Amendment 2026-12-30: dictated words enter the field as one native edit

Decided for werk-flow/werkflow-planning#707. It adds to [Dictation](#dictation).

- **The phone inserts, not the app.** Only the phone knows what was typed a moment ago; the app's copy lags behind, and writing it back lost letters in a trial. `apps/mobile/modules/text-insertion` checks and edits in one step on the UI thread. If the text or the cursor changed since the start, the words stay out of the field and go back to the app, which offers them for that field only.
- **An unfinished word on Android refuses nothing.** Its keyboards keep the last word open until a space follows, so "type, tap the microphone, speak" would always fail. Noting the place closes the word. The edit then also closes the keyboard's old connection, because a late call would write the old word over the new ones.
- **Marked text on the iPhone refuses.** There it is an unfinished choice, as with a Japanese keyboard, and the edit would end it.
