# Realtime and caching

This doc owns virtue 2 in `AGENTS.md`: immediate feedback, complete reads, caching and freshness. [Performance](performance.md) owns the measurement.

## How to work

Decide feedback, freshness and read shape before you write the component.

### Add a mutation

1. Write the Server Action in its domain's `actions.ts`: parse the input, [establish the caller and the permission](security.md#add-a-server-action-or-route-handler), then write ([related rows in one call](code-quality.md#write-related-rows)). Use the admin client only when RLS cannot express the write.
2. Call `updateTag()` only for a `CACHE_TAGS` entry that a cached reader of the changed data carries.
3. Pick the first-frame feedback from the `werkflow-design` skill's feedback table, under [feedback and stability](#feedback-and-stability). A flow that leaves the page ends with `untilPageLeaves()`.
4. Name every view that shows the changed rows. An action that revalidates (`revalidatePath`, `updateTag`, a cookie) renders the route into its own response: await the new props with `useSettleOnChange`, never `router.refresh()`. Otherwise start `router.refresh()`, unless the flow navigates: `router.push()` or `router.replace()` renders its target fresh, and a refresh after it takes over the navigation (`lib/conventions/navigation-refresh.test.ts`). The action revalidates the page it leaves, so Back restores that page with the change. Finish with `view.refresh()`, or pass the view's read as the `settle` option of `useServerAction`. The own write never waits for Realtime.
5. Name the sessions that must see the change. The changed table is published, or the mutation touches a published owning root.
6. Write a contract that holds the write open with `holdWrite` and checks the screen before and after the answer, as `tests/ui-contracts/team-qualifications.spec.ts` does. Run `bun run test:ui tests/ui-contracts/<file>.spec.ts`.

### Add Realtime data

1. Confirm the UI needs live updates a route refresh cannot serve.
2. In the migration: add the table to the `supabase_realtime` publication, publish INSERT and UPDATE only, create the unique `(id, organization_id)` index `<table>_replident_idx` (unless a unique constraint provides one), set `REPLICA IDENTITY USING INDEX` on it, and add the `emit_realtime_deletion` trigger with the `app.deleting_organization_ids` WHEN clause of `20270111100001_index_every_foreign_key_and_skip_teardown_triggers.sql`, so an organization's deletion skips it (`supabase/tests/realtime_deletions.sql`). A table whose rows each belong to one person, read through a select-own policy, gets no trigger: a notice reaches every member. List it in `OWN_USER_REALTIME_TABLES`.
3. Add the table to `REALTIME_TABLES` in `lib/realtime/tables.ts`. Run `bun run realtime:check`; it fails until the migration and the list agree, and on FULL identity.

Wrong turn: publishing a ledger or a link table. Publish the mutable owning root, so one row signals one authoritative read.

### Add a list

1. A list a person pages through is server-paginated. Copy `lib/requests/list-page.ts` and `lib/requests/list-page-server.ts`: the URL state, then a service-only paging function (`list_request_page`) that applies search, filters, counts and order before the page boundary.
2. Read complete lists through `readAllRows` or `readCompleteRows`. Fail on overflow. Scripts use `gh api --paginate` and streaming byte limits. Cursors include a unique tie-breaker in both order and boundary (`lib/conventions/script-read-bounds.test.ts`).
3. Send every organization-sized id list through `readInBatches`, never `.in()`.
4. A picker of an organization-sized kind passes the whole `useJobEntityOptions` result to the registry select. A new need adds a kind or purpose in `lib/jobs/option-types.ts`, never a preloaded array.
5. For a paging or search function, run `bun run test:verify --group sql:list-pagination`.

Wrong turn: unpaged `.select()`. PostgREST silently truncates. Long `.in()` URLs fail at the gateway.

### Add a reader

1. Read per request. Wrap repeated work of one render in `react.cache()`. A GET handler uses `withReadRequest` ([security](security.md#read-request-authorization-reuse)).
2. Cache across requests only when every condition under [cross-request caching](#cross-request-caching) holds. Tag the reader with a `CACHE_TAGS` entry and throw through `failCachedRead` on a failed read.
3. A read that starts on mount, on channel join or beside a save is a kind in `lib/data/background-reads.ts`. A kind that names no record, or signs a file address, carries `organizationId`. A read by id relies on the reader's organization filter. A prestart member's own-item read sits in `SELF_SERVICE_READS`.
4. Run `bun run test:unit lib/data lib/conventions/live-view-reads.test.ts`.

Wrong turn: a Server Action for a background read. One client's actions run one after another, so the read delays the next save.

### Add a live view

1. Use `useRealtimeRouterRefresh({ tables })` for server props, `useLiveView({ tables, read })` for client data. List every published source table (`lib/conventions/live-view-tables.test.ts`). Gaps (`lib/conventions/live-view-table-gaps.json`) only shrink.
2. Seed the view with `initialData` and key the component by entity id.
3. On a failed read, wrap the rows and their actions in `StaleRegion` while `isStale` is true.

Wrong turn: your own channel, interval or focus listener, which races the shared debounce.

## Checklist

- One save is one route render: no client refresh follows a revalidating Server Action (`tests/golden/route-renders.json`).
- An optimistic list edit (`useOptimisticList`) leaves the list only after an authoritative read confirms it; until then its row carries `data-unconfirmed` and `aria-busy`, and `<html data-unconfirmed-layer>` covers a removal.
- A saved result reaches every view that shows it, and another session within the live target.
- Any read of an organization-sized table or set-returning function has a page boundary, a limit or a reviewed bound. An id list in a PostgREST filter string (`.not`, `.filter`, `.or`) is a literal or a reviewed bounded site.
- A picker of an organization-sized kind searches on the server one page at a time, keeps the selected records, offers „Erneut laden“ after a failed read, and orders numbers naturally in the database.
- Every background-read kind answers 401 without identity and 403 for a foreign organization.
- Client state adopts new server props during render, never in an effect, which can starve under hydration. Seed clock state in render and tick in an effect. A settled page's main thread goes idle.
- The authenticated layout waits for identity, organization and profile only.
- No layout awaits a read outside a `Suspense` (`lib/conventions/layout-loading-boundary.test.ts`).
- A reader that runs on every event of every session pins its queries per role and reads in proportion to the pending work, never the closed history.

## Never

- Wait for the network before you acknowledge an action, or raise a pending flag by hand outside `HAND_PENDING_STATE`.
- Bind pending state to a router transition: no `useTransition` and no async `startTransition` callback. Recorded exceptions: `RefreshButton`, and the document library's navigation.
- Poll. The one interval is the wall-clock tick in `hooks/use-wall-clock-tick.ts`. A countdown derives its value from that clock, never from a timeout its own state update starts again.
- Show a toast.
- Truncate a list silently, or turn an overflow or a failed related read into an empty list.
- Invalidate a tag that no cached reader carries.
- Cache a permission fact across requests.
- Shorten `REALTIME_DEBOUNCE_MS`, give a surface its own debounce, or close a dialog or refresh after a save behind a timer.
- Reopen a rejected performance hypothesis without new measured evidence: a wider `REALTIME_DEBOUNCE_MS` or two-second target, pooler URLs for HTTP clients, `async` as CPU offload, an index per filter, a cache per read, removed fallbacks, or Broadcast, polling or read replicas.

## Verify your work

1. Run `bun run test:unit`, `bun run test:ui`, and each lab or wall-clock group `bun run test:plan` names ([performance](performance.md#how-to-work)).
2. Look at the change in the browser: the first frame after the click, the confirmed state, a failed write, and a second signed-in session.
3. Record in the slice record whether a new reader may be cached across requests, with the reason.

## Feedback and stability

- **Optimistic by default.** A toggle, reorder, drag, status move or list edit changes the screen at once. Each names its edge cases; the database decides. A revert restores the state and says in German, from the server's error kind, what went wrong and why it flipped back.
- **Pending-only writes.** Invoices, recorded time, Perioden and payroll wait for the server, pending where the action happened. `lib/conventions/pending-only-writes.json`, which only shrinks, says why.
- **A create lands in place.** On submit the dialog closes and a row appears at its final position with what the user typed; only server-computed fields, such as the Auftragsnummer, show a skeleton. On confirm it becomes the real row without moving. `useOptimisticList` requires a `placement`, and its strategy is the list's record of how the shell row finds its index: `client-key` sorts every row by values the draft carries, `server-time` by a server timestamp the draft stands in for with the client's clock, `creation-order` keeps the reader's creation order, `surface-sort` leaves it to the surface's own sort. A list declared `no-inserts` offers no `insert`. Where the reader breaks ties by a server value such as the row id, the comparator breaks them by a value the draft carries. Each insert placement has a case in `lib/ui/create-placement.test.tsx`; `lib/conventions/create-placement.test.ts` holds that and the baseline, which only shrinks.
- **No jumps.** One skeleton per region, never one after another. An optimistic result stays where it landed: parking a job does not re-sort the Parkplatz on confirm. Two jumps are allowed: a revert with its message, and another person's realtime change, which never moves what the user drags, types or reads; scroll anchoring holds and the change is highlighted. The user's own drag or sort change animates.
- **Granular loading.** A whole-page skeleton shows only for a navigation, a reload or an organization switch. A tab has its own `loading.tsx` or `Suspense` boundary and shows its body skeleton under the unchanged header.
- **Wait ladder.** The pressed or busy state shows at once; no spinner under about one second, which only flashes; a spinner up to about five; then a line saying what is happening; past about ten, progress or steps. A failure shows at once.
- **Forbidden is impossible.** A disallowed action is not offered (hidden, or disabled with its reason); a disallowed drop target refuses. The UI reads the rule the server enforces (`lib/ui/action-prechecks.ts`); the server check and the revert stay as the net.
- **A revisit shows the last view.** Back, forward and a sidebar revisit in the session render the page as last seen, read at once and update in place: the one stated exception to fresh data. Writes still check against the server.

## Caching layers

### Cross-request caching

Use `unstable_cache()` with tags, or `'use cache'` with `cacheTag()` when a whole function result is the cache unit. Cache a reader across requests only when all of these hold:

- Its key holds every identity the result depends on, such as the user id or the organization id.
- It runs without a cookie-bearing database client.
- Its result is not a permission fact. Membership, role, lifecycle, access blockers and responsibilities are read fresh on every request.
- Every write that changes the result invalidates the reader's tag.
- A failed read throws. It never caches an empty or default result.
- The surface does not need the live value. Calendar windows, list pages and attention derivations read per request after authorization.

A cache hit is never an authorization proof. `CACHE_TAGS` in `lib/data/cached.ts` is the one list of tag names. A route handler calls `revalidateTag(tag, 'max')`, because `updateTag()` works only inside a Server Action.

### Permission facts

`loadMembershipCandidates` shares membership facts only within one GET request or one React render. Every approval action reloads the responsibility configuration with the current server time and Berlin business date, so a stale render around midnight never extends an expired substitute's authority.

### Backend request capacity

One scheduler per server process (`lib/supabase/request-scheduler.ts`) caps concurrent Supabase fetches and reserves part of that capacity for foreground work. A GET handler that serves optional shell or section data passes `{ priority: 'background' }` to `withReadRequest`.

## Server-paginated lists

A server-paginated list selects and counts the matching identities in the database before it fetches page rows.

- Search, filters, aggregate counts and deterministic order apply before the page boundary. Slicing a complete organization in the client is not server pagination.
- A record number such as `ANL-2026-1000` orders by prefix, year and numeric sequence, never as text. A reader that sorts in TypeScript uses `compareRecordNumbers` in `lib/format/record-number.ts`. A `.range` or `.limit` on a text-ordered number column picks the wrong records before any sort.
- The paging functions are service-only and receive an already-authorized organization (for jobs, also role and identity). Joined tenant tables stay organization-scoped.
- Document link predicates use database existence checks, never an organization's link ids as a URL filter.

## Complete lists

A picker receives its whole list only when the list is bounded by nature, such as one company's members, teams and folders, or one customer's sites, contacts and equipment. Inventory suppliers come whole up to 1,000 and fail visibly above. Every other picker searches through the `'entity-options'` background read.

## Realtime model

- The transport is `postgres_changes` on one channel per organization. `components/realtime/realtime-provider.tsx` owns the channel and binds every table in `REALTIME_TABLES`. WerkFlow support belongs to no organization: its area's provider (`SupportRealtimeProvider`) binds only the user's own rows of `problem_report_signals`.
- Events are invalidation signals that never authorize a record read. A client-supplied organization filter is no authorization boundary.
- An INSERT or UPDATE event reaches a receiver only while it may select the primary key, and carries only the columns it may select. A published table with column grants keeps `id`, `organization_id` and `updated_at` granted.
- Supabase applies RLS to INSERT and UPDATE events but not to raw DELETE events, so the publication carries INSERT and UPDATE only. Triggers insert minimal rows into `realtime_deletions`, whose SELECT policy checks current membership. The provider turns a permitted notification into a DELETE invalidation with only `id` and `organization_id`. Notifications expire and are no replay log. Application and publication changes roll out together.
- Each feature publishes the mutable rows that signal a new authoritative read. Immutable revisions, links and ledgers stay unpublished and touch an owning root ([data model](data-model.md)). A published row never becomes a second cache. A provider mounted on every page filters events to the rows it shows.
- The project-detail delete-exit watcher alone may use the raw event.
- WerkFlow KI's chat is the owner's exception (decision 31) to the Broadcast ban: a private topic per thread, sent by the server, joined only by its author through `components/ki/use-ki-live.ts` ([AI automations](../features/ai-automations.md)).

## Refresh patterns

### Reads outside the Server Action queue

A read on mount, on join or beside a save uses a GET handler, because a client runs its Server Actions and router refreshes one after another.

- `lib/data/background-reads.ts` is the closed registry of background readers. Each kind pairs an input schema with a reader that keeps its own membership and subject checks. A new kind is a new public read endpoint: follow [security](security.md#read-request-authorization-reuse) first.
- Every such GET authenticates the session, requires the requested organization to equal the active one, and returns a private, non-cacheable response.

### Live list pages

A paginated live list uses one server reader for its first render and its GET refresh. A confirmed creation leaves the overlay only after a read that started after the confirmation.

## Client freshness contract

The two live-view hooks implement the contract; a surface never re-implements it. ESLint messages cite these rules by number.

1. **The provider owns subscriptions.** Components use hooks, never channels. Unsubscribe channels without disconnecting the browser client's socket. Each hook debounces its tables together. The recorded `onAuthStateChange` exception is `app/**/reset-password-form.tsx`, which must react to `PASSWORD_RECOVERY`.
2. **Focus and visibility catch-up belong to the provider.** A return to the tab after a minimum absence dispatches one coalesced catch-up. A shorter absence dispatches nothing: the open socket delivered every event. A reconnect always catches up.
3. **Server props are mount-time data for live components.** `initialData` seeds the first paint; after mount the reader is authoritative. Key a live component by entity id, or pass `resetKey` where remounting is impossible.
4. **Mutations refresh route-first, then refetch.** Start `router.refresh()` and finish with `view.refresh()`. Reversed, a stale payload overwrites the fresh read.
5. **Reads run in order and keep the last known data.** A same-input read follows the one in flight once; another `readKey` or `replace()` aborts it. A person's refresh or retry control calls `replace()`, a save `refresh()`. A reader writes nothing: `onCommit` applies what it learned. A failed read keeps the data and sets `isStale`, which keeps dependent actions inert.
6. **Dialogs suspend, then catch up once.** Open dialogs, sheets and dropdown menus suspend reads and route refreshes through `components/ui/open-dialog-context.tsx`; one catch-up fires after close. A held catch-up sets `<html data-live-read-held>`.
7. **The own save's echo renders nothing**, because its response rendered the route. A save runs through `ownWrites.track`. The route refresh skips an event of a row the save named whose `updated_at` it returned, and holds a stamped event for a running save, until `OWN_SAVE_HOLD_MS` after the newest save started.

An `eventFilter` that inspects payload columns treats a missing column as relevant, because a deletion notification carries only `id` and `organization_id`. Synthetic catch-up events bypass every filter.

The provider catches up after database readiness to cover writes between join and confirmation. A confirmation timeout or database subscription error triggers one fallback catch-up per interruption and replaces the channel. The replacement catches up when ready. Failed reads follow rule 5. A recovery read starts after the invalidation and covers the same scope and window. Views that subscribe after readiness catch up then (`lib/realtime/listener-registry.ts`).

## Latency targets

- A change in one session is visible in another signed-in session within two seconds (`LIVE_TARGET_MS` in `lib/testing/responsiveness-tolerance.ts`).
- The time-correction dialog reaches usable form options within five seconds of opening (`TIME_CORRECTION_READY_MS`).

[Testing](testing.md#deadlines-and-measured-scenarios) owns how these targets are measured.

### Shared layout and clock readiness

Optional shell reads, such as the clock, active jobs and attention counts, never block page content or a route refresh. An absent clock response is unknown state, not a clocked-out session. The clock provider is ready only after a successful read for the current organization; its controls stay disabled with retry until then.

## Organization switch confirmation

The organization provider publishes a new active organization only after the cookie write completes, and keeps its switch lock until matching server props arrive. A rejected write keeps the current scope with visible failure.

The app layout keys the entire client subtree below `OrganizationProvider` by the organization the server rendered (`OrganizationClientScope`). Pages, shell providers and Realtime listeners then start fresh together. A late confirmation from the previous organization shows nowhere; its failure shows without a retry. Keep organization state inside this boundary; browser storage and module caches outlive a remount, so they scope tenant data by organization and person. Enforced by `tests/ui-contracts/organization.spec.ts` and `lib/conventions/organization-client-scope.test.ts`.
