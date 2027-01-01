# 0010 — Offline field sync contract

- **Status:** accepted (2026-11-09)
- **Date:** 2026-11-09
- **Owner:** Product owner (Tamay), who set the offline time window and the device data rule on 2026-11-09 (werk-flow/werkflow-planning#22)
- **Affects:** every phone write that can start without signal, its server endpoints and device storage; [architecture](../technical/architecture.md#offline-field-sync) states the rule, [security](../technical/security.md#browser) the device data line

## Context

A field worker loses signal in a basement or on a remote site and still has to record time, a report and photos. The web phone interface must keep that work across signal loss and a restart, then send it once the signal returns. A React Native client follows in V2. If the server side were built around browser features, the native client would need a second contract, and money-relevant time events would have two replay paths to keep correct.

## Decision

### One server contract for web and native

1. Offline field work syncs through versioned route handlers under `/api/field-sync/v1/`. Never through a Server Action: its endpoint ids change per build, it carries no version, and a native client cannot call it.
2. A handler accepts the Supabase session cookie or an `Authorization: Bearer` access token and resolves both to the same caller context. A cookie-authenticated request passes `verifySameOriginJsonRequest` first.
3. Requests and responses are JSON. No `FormData`, `Blob`, `File` or other browser type reaches the server path.
4. File bytes go to storage directly through a signed URL ([add a storage path](../technical/security.md#add-a-storage-path)). A sync operation carries the storage key, never bytes.
5. Only device storage is web-specific: IndexedDB, Cache Storage and the service worker sit behind one small client interface, which the native client replaces.
6. A breaking change to the envelope or an outcome code goes to `/v2/`. `v1` stays served until no supported client sends it.

### The operation envelope

Every write is one operation:

| Field | Rule |
| --- | --- |
| `operationId` | A UUID the device creates once, when the user acts. It is the idempotency key and never changes on a resend. |
| `kind` | The operation type, such as a time event. The server accepts only kinds `v1` names. |
| `capturedAt` | The device clock when the user acted. |
| `sentAt` | The device clock at this send. The server compares it with its own receipt time to measure clock skew. |
| `organizationId` | A hint. The server resolves the caller's organization itself and refuses a mismatch; it never switches to the hinted one. |
| `payload` | The kind's fields, parsed with a schema before first use. |

The server stores a hash of the normalized envelope without `sentAt`. The same `operationId` with the same hash returns the stored result as `replayed`. The same `operationId` with a different hash is refused with `idempotency_conflict`. Time transitions already work this way inside `transition_time_activity`.

### Outcome classes

Each response carries `{ outcome, code }`. The client branches on `outcome`, shows `code` through its own German copy, and never parses a message.

| Outcome | Meaning | Device shows | Example codes |
| --- | --- | --- | --- |
| `accepted` | Written now. | sent | `accepted` |
| `replayed` | Written by an earlier send of this `operationId`. | sent | `replayed` |
| `rejected` | Permanent: identity, permission, closed period, validation, an expired window, or an `operationId` reused with other content. | failed, kept until the user or the office resolves it | `forbidden`, `organization_mismatch`, `closed_period`, `invalid`, `outside_recording_window`, `idempotency_conflict` |
| `conflict` | The server state moved: an expected version no longer holds, the office changed the record, or the event needs the office. | conflicted, never overwritten automatically | `version_conflict`, `office_changed`, `correction_requested` |
| `retry` | Transient: network, timeout, server error, a session that needs a new token. | pending | `unavailable`, `unauthenticated` |

The codes are stable. A new code comes with its client handling. An unknown code counts as `retry` for a 5xx status and as `rejected` otherwise, so a newer server never makes an old client drop an operation.

### Replay rechecks everything

A replayed operation is a fresh request. At replay time the server establishes identity, organization, role, object permission, lifecycle and closed periods ([add a Server Action or route handler](../technical/security.md#add-a-server-action-or-route-handler)). Nothing the device stored at capture time counts as proof. A write that needs atomic authorization reauthorizes inside its database function ([Supabase access model](../technical/architecture.md#supabase-access-model)). A revoked membership, a lower role, a foreign organization's id and a closed period each end in `rejected`, proven by a boundary test on the real handler.

### Conflict rules

- Server state wins. A device never overwrites an office change; it shows the conflict and the server's current state.
- Recorded time changes only through the versioned time function or an audited correction. A conflicted, rejected or late time event is never dropped: it stays visible on the device until resolved.
- **Offline time window.** An event captured without signal keeps the phone's captured time and is marked offline-captured. The server accepts it automatically when it arrives within 24 hours of `capturedAt` and outside a closed period. A later event becomes an audited correction request for the office (`correction_requested`). After 7 days, the recording deadline of the minimum wage law, the server refuses it (`outside_recording_window`). Both limits are one server value each, so field research can change them without a client release. The time server work (werk-flow/werkflow-planning#317) fixes the clock-skew tolerance and stores captured, sent and received times for the audit.

### Device data

A phone keeps only the signed-in user's own assignments for the current Berlin day. It deletes them on the next Berlin day, on sign-out and on an organization switch. The server never trusts device data. Unsent operations are the user's work, not a cache: sign-out first tries to send them and names what stays unsent before the user confirms.

### Sync triggers

There is no background sync on iOS (see below). The client sends on app start, on the `online` event, on `visibilitychange` to visible, and on an explicit „Jetzt senden“ action. Code that sends on another trigger also sends on these.

## The iOS Safari limits we design around

Each limit names the version it applies to and its primary source.

| Limit | Applies to | Design consequence | Source |
| --- | --- | --- | --- |
| No Background Sync API: Safari ships no `SyncManager`, on macOS or iOS. | Every Safari release to date | Sync runs only while the app is open, on the triggers above. | [MDN browser-compat-data, `api.SyncManager`](https://github.com/mdn/browser-compat-data/blob/main/api/SyncManager.json) (`version_added: false`, [WebKit bug 182565](https://webkit.org/b/182565)); [MDN, Background Synchronization API](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API) |
| Script-writable storage (IndexedDB, LocalStorage, service worker registrations and Cache Storage) is deleted after seven days of Safari use without user interaction on the site. A Home Screen web app is not part of Safari and has its own counter of days of use. | iOS and iPadOS 13.4, Safari 13.1 and later | Field workers use the Home Screen web app. The device holds only today's data, so an eviction loses at most unsent operations, which the app sends on every open. | [WebKit blog, Full Third-Party Cookie Blocking and More](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/) |
| Origins default to best-effort storage, evicted least-recently-used under storage pressure or after a period without use. An active page and a persistent origin are exempt. | Safari 17, iOS and iPadOS 17 and later | The app calls `navigator.storage.persist()` and records its answer; it never assumes persistence. | [WebKit blog, Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/) |
| `navigator.storage.persist()` exists; WebKit grants it by heuristics such as whether the site is opened as a Home Screen web app. | `persist()` since Safari 15.2; the grant heuristics since Safari 17 | A refused `persist()` is a normal state, shown in no error. | [MDN browser-compat-data, `api.StorageManager`](https://github.com/mdn/browser-compat-data/blob/main/api/StorageManager.json); [WebKit blog, Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/) |
| Quotas: an origin may use up to 60 % of the disk in a browser app and 15 % in other apps; all origins together up to 80 % and 20 %. A Home Screen web app has the browser quotas. `navigator.storage.estimate()` reports usage and the origin quota, an upper bound, not a guarantee. | Safari 17, iOS and iPadOS 17 and later; `estimate()` since Safari 17 | Every device write handles `QuotaExceededError` as a visible failure. Photos stay drafts only until upload. | [WebKit blog, Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/); [MDN browser-compat-data, `api.StorageManager`](https://github.com/mdn/browser-compat-data/blob/main/api/StorageManager.json) |
| A Home Screen web app has cookies and storage separate from Safari. Local storage is not copied at install; a login in Safari does not sign in the web app. | iOS and iPadOS, as Apple stated for iOS 17 | The app keeps its session in cookies and never expects data from a Safari tab. A device test installs the web app and signs in inside it. | [Apple, WWDC23 "What's new in web apps"](https://developer.apple.com/videos/play/wwdc2023/10120/) |
| `<input type="file" accept="image/*" capture>` opens the camera. | iOS Safari 10 and later | The photo draft uses the file input first; it needs no camera permission flow. | [MDN browser-compat-data, `html.elements.input.capture`](https://github.com/mdn/browser-compat-data/blob/main/html/elements/input.json); [HTML spec, the `capture` attribute](https://w3c.github.io/html-media-capture/#the-capture-attribute) |
| `getUserMedia` works in a Home Screen web app in standalone mode. Permission goes through the system prompt and Privacy & Security settings. Regressions in standalone mode have been reported across releases. | iOS 13.4 and later; permission model as of iOS 17 | A live camera view stays optional; the file input remains the fallback. | [WebKit bug 185448 (resolved, fixed)](https://bugs.webkit.org/show_bug.cgi?id=185448); [Apple, WWDC23 "What's new in web apps"](https://developer.apple.com/videos/play/wwdc2023/10120/) |
| EU: Apple planned to remove Home Screen web apps in the EU with iOS 17.4, then kept them, built on WebKit. Its current DMA page names no web app restriction. Any site added to the Home Screen opens as a web app on iOS 26. | iOS 17.4 and later; iOS 26 | Field workers in Germany can install the web app. The device test checks it on a device set to the EU region. | [Apple, DMA and apps in the EU](https://developer.apple.com/support/dma-and-apps-in-the-eu/); [WebKit blog, WebKit Features in Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/) |

Apple's 2024 statement that kept the EU web apps is no longer on its developer site; only news coverage quotes it. A change in the EU status reopens this record.

## The device test matrix

Android Chrome and iOS Safari are equal targets: many field workers use Android phones, privately and as work phones. A field journey passes on both.

| Device | Proves | Cannot prove |
| --- | --- | --- |
| Mac Safari | WebKit's IndexedDB, Cache Storage and service worker behavior, a reload with the Mac's network turned off | Home Screen install, iOS storage separation, eviction, the camera |
| iOS simulator | The Home Screen web app, its separate storage, standalone mode, sign-in inside the web app, offline through the Mac's network | Real eviction under storage pressure, the camera, real signal loss |
| Android emulator, Chrome, current Android with Google Play | Chrome's install to the home screen, the installed app's standalone mode and storage, offline through the emulator's network, the camera input with the emulated camera | Real eviction under storage pressure, real signal loss, a manufacturer's battery saver |
| Chrome emulation at 375 px, Android profile | Layout and touch at phone width, `context.setOffline(true)` journeys in Playwright | Any WebKit or iOS behavior, eviction, the camera |

No device in the matrix proves eviction or a real camera. Those stay covered by the design rules above, and by a real phone once one is available.

## Rejected alternatives

- **Server Actions for sync.** Faster to build for the web, but unversioned and unreachable for a native client.
- **Background Sync, or periodic sync in the service worker.** iOS has neither, so the design cannot depend on them.
- **Device time as truth without a window.** An old or skewed event would land in payroll without office review.
- **A multi-day assignment cache.** More offline reach, but more personal data on a possibly shared phone. Field research decides whether a later stage needs it.

## Revisit triggers

- Field research shows workers are offline for more than a day at a time: change the window values, not the design.
- Safari ships Background Sync, or Apple changes Home Screen web apps in the EU.
- The native client needs an operation the envelope cannot express.

## Amendment 2026-11-09: late offline time events need the user's correction request

Decided by the E7 lead for werk-flow/werkflow-planning#317. The accepted text above stays as written; where it differs, this section wins.

- **Late events.** An offline time event that arrives more than 24 hours and at most 7 days after `capturedAt` is not recorded and creates no request. The server answers `conflict` with the code `correction_required`, not `correction_requested`. The device keeps the event visible and offers a `Zeitkorrektur` prefilled with the captured times. The person files it through the existing audited correction path, and the office decides it there.
- **Why.** That path establishes its caller from the cookie session, so a bearer request cannot reach it unchanged. A correction also proposes clock-in and clock-out pairs, and one late transition is half a pair.
- **Unchanged.** After 7 days the server refuses the event with `outside_recording_window`. A field sync kind for correction requests, which the native client needs, waits for V2.
- **Values fixed by #317.** The caller's organization is the active one, chosen as for every request: the organization cookie among the current memberships, otherwise the first. An operation naming another organization is `rejected` with `organization_mismatch`; a caller without a current membership gets `forbidden` for the whole request. The clock-skew tolerance is 5 minutes: a `capturedAt` later than that after receipt is `rejected` with `invalid`. A captured time before the person's last recorded event is `conflict` with `version_conflict`. A transition whose session needs the recovery decision answers `conflict` with `recovery_required`, also on every resend. The operation stores `capturedAt` and `sentAt`; its creation time is the receipt time. The three limits are named constants in the database function `transition_time_activity`.

## Amendment 2026-11-09: an offline time event is never recorded after its receipt

Decided by the E7 lead on the review of werk-flow/werkflow-planning#317.

- **Recorded time.** A `capturedAt` up to 5 minutes after receipt is recorded at the receipt time, because nothing happens after the server receives it. A later transition then never ends a segment before it started. The operation keeps the device's `capturedAt` and `sentAt`, and the window, the closed period and the order rule still check that `capturedAt`.
- **Blocked job.** A start or switch onto a job the office blocked meanwhile, by an open blocker or start dependency, answers `conflict` with `office_changed`, never `retry`.

## Amendment 2026-11-09: the today snapshot

Decided for werk-flow/werkflow-planning#318.

- **Read.** `GET /api/field-sync/v1/today` answers the caller's own scheduled job visits on the current Berlin day, limited to jobs the caller is assigned to, with the field facts of the work pack before work starts: schedule, customer and contact with phone, site with address and access, goal and instructions. Every field is named; nothing the online work pack hides from its assignee is in it. `lib/field-sync/today-snapshot.ts` owns the JSON shape.
- **Freshness.** The snapshot names its Berlin day and `validUntil`, the next Berlin midnight, so a device drops it by comparing instants and never computes a Berlin date. It carries a content `version`, also its `ETag`. A request whose `If-None-Match` names it gets `304`, and the device moves its „Stand“ to that time.
- **Organization.** An optional `organizationId` query value is a hint, refused with `organization_mismatch` when it is not the active organization, as for an operation.
- **Device.** The answer's outcome decides, never its status. A `rejected` answer with `forbidden` or `organization_mismatch` deletes the device's day: the person lost access. A `retry` answer, a `rejected` `invalid` answer (a fault of the client, not an access change) and a body that is no refusal keep it. The web device refreshes on the field worker's start page, where the app opens, and on `online`; a return to the visible app is the Realtime provider's catch-up for the page on screen, so the stored day can be older than that page. The „Stand“ says how old.

## Amendment 2026-11-10: a wipe that cannot finish

Decided for werk-flow/werkflow-planning#318.

- A wipe (sign-out, organization switch, a lost membership) deletes the database and signals every tab. The stored day names the wipe signal it was saved under, and every reader refuses a day saved before the latest one, so a deletion that fails or waits for another tab exposes nothing. A sign-out waits only until the browser reports the deletion done, failed or blocked by another tab, never for a blocked deletion to finish.
- Readers fail closed: a device that cannot read the wipe signal shows no stored day, and the page stays „Gerade kein Netz“.
- The wipe does not also empty the record before the delete. That second layer would protect only a browser without localStorage, which now shows nothing anyway, and it cost about 100 B of every cold start, because the wipe sits in a startup chunk.

## Amendment 2026-11-10: a sign-out never hangs on the wipe, and a lost claim ends the shown day

Decided for werk-flow/werkflow-planning#318.

- A sign-out waits at most 1.5 seconds for the deletion, because a deletion queued behind one another tab blocks reports nothing until that one ends. Readers already refuse the day by then.
- The wipe removes the device claim before it writes the signal, and a tab drops its shown day at either change. A signal that cannot be written, such as on a full quota, still ends the day in every tab.

## Amendment 2026-11-11: when a start page may claim the device

Decided for werk-flow/werkflow-planning#318.

- The start page takes the person and the active organization from the app's client state, not from its server props, so the clock actions' responses carry no ids.
- It claims the device only under the wipe signal it loaded with. Only an explicit organization switch in the same tab renews that signal, to the one its own wipe wrote before it shows the new organization. A person known only later, or an organization a membership fallback chose, keeps the old signal. Any other wipe since then, a sign-out's in another tab during the switch included, blocks the claim until the next start page.
- A start page that sees another tab's wipe signal, or another tab clearing all of localStorage (a `storage` event, which never fires for a tab's own writes), drops its claim at once and claims nothing more until the next start page, also when its refresh code finishes loading after the event. A refresh in flight then no longer owns the device, and no reader shows a day saved under the dropped claim. It never writes the wipe signal itself, so two tabs cannot answer each other's signal forever.
- A claim names its tab: `userId:organizationId:token`, with a random token per tab. Readers compare only the person and organization; a claim without a token, from a tab open across a deployment, matches no reader, and the next start page replaces it. A refresh still owns the device only while the claim carries its own token. A tab that drops its claim after another tab's wipe removes it only if it still carries its own token, so a claim another tab made meanwhile, and that tab's day, stay. The static wipe removes the claim whatever it holds.
- The page a person lands on after a session ends wipes the phone again. Every sign-out lands on an `(auth)` page once its session ended, so a day any tab saved while that session still answered is gone, whatever that tab does next.

## Amendment 2026-11-12: owner-accepted residual exposure

The owner accepted two residual exposures of the phone's stored day on 2026-11-12 (werk-flow/werkflow-planning#22). [Security](../technical/security.md#known-residual-exposure) lists them until they close.

- **Access that ends while the phone has no signal.** A person the office removes or suspends, or whose session expires, keeps reading their own assignments of the current Berlin day on a phone without signal. The day goes at the next Berlin midnight at the latest, and at once when the phone is online: the server's refusal deletes it, and an ended session lands on a login page, which wipes. The alternative is no reading without signal.
- **A sign-out that another tab races.** A start page stores the day in the milliseconds around another tab's sign-out and closes or freezes before it handles that tab's wipe signal, and the signing-out tab never reaches a login page, because it is closed first or its last sign-out request fails. Then the day of the person who signed out stays readable in that browser profile: customer and contact names and phone numbers, site addresses, access notes and instructions. It goes with the next wipe (any sign-out, any visit to a login page), with a start page of another person or organization, and at Berlin midnight. Closing it would need a session check on a read that must work without network.

## Amendment 2026-11-12: report drafts

Decided by the E7 lead for werk-flow/werkflow-planning#320. The owner accepted the lost-access rule and the seven-day limit on 2026-11-12 (werk-flow/werkflow-planning#22); each is one constant in `lib/field-sync/device/draft-store.ts`.

- **Kind.** `work_artifact.draft` carries a new Arbeitsnachweis of a job as its author's draft revision, with up to 20 photos. The device creates the ids of the Arbeitsnachweis, its revision and each photo link once. The envelope's `capturedAt` is when the person last changed the draft. `lib/work-artifacts/validation.ts` owns the payload.
- **Photos.** Each photo goes to storage through the document upload path first and becomes a document of the job. The operation names document ids, never bytes and never a storage key: the server derives every key itself. A photo must be an undeleted document of that job that the caller uploaded. The web device uploads through the document upload actions; an upload endpoint for the native client waits for V2.
- **One write.** One database function writes the revision and its photo links and records the operation with its hash and the device's clocks. A resend answers `replayed`, also after the person lost the job: the draft arrived, and the phone drops its copy. The same id with other content, or from another person, is `idempotency_conflict`. A revision the author already saved online under the draft's revision id, without photos, is adopted: the function records the operation and answers `replayed`.
- **A draft stays a draft.** The operation never submits. A review, a customer decision and a signature need the online paths. An Arbeitsnachweis that exists is never written over: `conflict` with `version_conflict`, or `office_changed` for a voided one.
- **Rechecks.** The handler establishes the membership, that the job belongs to the organization, and a field worker's assignment, before the function and again inside it. Each refusal is `rejected` with `forbidden`.
- **Author.** The payload names the draft's author. A session of another person answers `retry` with `unauthenticated`, and the draft waits for its author. A tab sends nothing after a sign-out or a sign-in page wrote the wipe signal, until a page names its person again, and that signal aborts a photo transfer in flight. Each photo's registration names the author too: `finalizeDocumentUpload` refuses another person's session with `uploader_changed` and registers nothing, and the draft waits.
- **Dialog code.** A field worker's job page loads the report dialog's code once the page is idle, so the first open without signal finds it. A load that fails stays silent until the next open, which loads again and shows the failure.
- **Device.** Drafts live in their own store, apart from the today snapshot, one record per draft with its person and organization. Every reader names both and gets nothing else. The static wipe never deletes a draft; sign-out and organization switch reach drafts through the unsent-work source. Text is stored as it is typed, a photo when it is taken. A write the device refuses, such as on a full disk, shows at the form.
- **Sending.** A draft is sent on app start, on `online` and on „Jetzt senden“ or „Erneut senden“. Only a draft that meets the rules of a saved draft goes by itself, and never while its dialog is open or a change made in it is still being written. The tabs of a phone send one after the other under one Web Lock. A draft is sealed only in the transaction that sees every photo uploaded; a photo another tab added meanwhile is uploaded first. Once the attach request has left, the draft no longer changes, an upload that ends later included, until an answer says the server holds nothing of it; an `organization_mismatch` is no such answer.
- **Lost access.** A `forbidden` answer, or a refused photo upload that the server's reader of the job's Arbeitsnachweise confirms, marks the draft „Kein Zugriff mehr“. It is never sent again. The person can delete it, and once 7 days have passed since the refusal, the phone deletes it on its next use, whoever uses it then; no code runs on an unused phone. Set to zero, the limit deletes it at once. The deletion runs whenever the draft code loads, for anyone: a field worker's job page loads it once idle, a page loads it when the phone may hold the person's drafts, and every page loads it at the dialog's first open. The sign-in page loads none of it, so a phone nobody opens a job on keeps such a draft until someone does.
- **Seven days.** A draft the person has not changed for 7 days is no longer sent by itself. It shows „Nicht übertragen“, goes when the person sends it again, and is deleted only when the person confirms the deletion.
- **Online save.** With signal and without photos, a new Arbeitsnachweis saves through its Server Action as before, under the draft's revision id, and the device's copy goes once every change is on the device. A save that gets no answer leaves the draft to the sync. If that save did land, the later attach finds that revision and answers `replayed`, and the server keeps one revision.

## Amendment 2026-11-12: where the lost-access deletion runs

Decided by the E7 lead for werk-flow/werkflow-planning#320. It replaces the last two sentences of the report drafts amendment's **Lost access** point.

- The deletion 7 days after a lost-access refusal no longer waits for a person who loads the draft code. A device mark (`werkflow:drafts-on-device` in localStorage, without a person) is set before the device stores any draft and removed once it holds none.
- The `(auth)` landing page and every job page read the mark. When it is set, they load the draft store lazily and delete every lost-access draft past its 7 days, of every holder. The sweep never sends, lists or changes a live draft. Every change of person on a shared phone passes the landing page, so a phone that only office users touch afterwards deletes it on its next use too.
- The draft code's send pass keeps running the same deletion.

## Amendment 2026-11-12: an online save seals the draft

Decided for werk-flow/werkflow-planning#320 after the Sol review. It adds to the report drafts amendment's **Online save** point.

- A draft without photos is sealed on the device before its online save leaves with the draft's revision id. A success removes the draft, and a refusal from the server unseals it. A save whose answer is lost leaves it sealed, so nothing changes the draft until the device's send of the same revision is answered. The attach adopts the author's own revision only for content that was never changed after that save. A save decides in one device transaction whether the draft goes online or with its own send, and the send seals only the state that save decided on: a draft another tab sealed or changed since is not sent from this form, and the form keeps its text.

## Amendment 2026-11-12: the draft marker of a revision

Decided by the E7 lead for werk-flow/werkflow-planning#320. It completes the **Online save** point: the server never relies on a client's behavior.

- `work_artifact_revisions.draft_changed_at` holds the device's last-change time of the draft a revision was written from. It is null for every revision not written from a device draft. The online save of a device draft writes it from the sealed draft, and the attach writes the envelope's `capturedAt` into it.
- The attach adopts a revision that already exists under the draft's revision id, and answers `replayed`, only when its author, organization, Arbeitsnachweis and `draft_changed_at` all match the draft it was sent. Any mismatch, a null included, answers `conflict` with `version_conflict`: the draft stays on the phone as „Nicht übertragen“, and nothing is overwritten.
- No client role reads the column: the server reads revisions with the service role, and the page's revision type leaves the column out.

## Amendment 2026-11-12: the time outbox

Decided for werk-flow/werkflow-planning#319. Where the accepted text above differs, this section wins.

- **Keeping an action.** A page whose signal is gone can load no code. So every page carries one static write: a clock start, switch or end that meets no network, or whose online call fails on its way, goes to localStorage with the time of the tap, the wipe signal of that moment, and the clock the server last confirmed with the time the page read it, already without job, customer and project names. The outbox code takes kept actions into IndexedDB when it next runs: at the app start, on `online`, on the page without signal and before a session ends. An online call writes its action down the same way before it starts, under its operation id, and removes it once the server answered; a take-in leaves that entry to its page while the page holds the call's Web Lock (two minutes without Web Locks), keeps every later action behind it, and takes it in once the page closed. An action leaves the kept list only after the outbox holds it. An action this version cannot read stays kept.
- **One chain.** One person's unsent events in one organization form a chain. They are sent in their order, one request per event, and the next one only after the server recorded the one before it. The first event expects the session and version the page read, unless the person's chain was settled after that read: then it expects what the chain's last answer named. Each later one expects what the answer before it named, and none after an end. Between sends an event keeps its operation id, captured time, organization and payload; only `sentAt` is new on each send.
- **A stopped chain.** A `rejected` or `conflict` answer, or 7 days without any answer, stops the chain at that event. Nothing behind it is sent. A page that shows the stopped chain refuses a new action that meets no network, because it would never be sent; an action a page kept before it could know waits behind the chain. The clock then shows the server's state, never the phone's. A refused event is sent again, unchanged, only when the person asks. A correction covers the chain's first session on its Berlin day, because the request records one clock-in and one clock-out: it opens prefilled with that day, start and end, and only that session's events leave the phone, after the request was filed. A deletion asks first and removes exactly the events it showed. What stays goes on from the clock the server confirmed. No answer deletes an event by itself.
- **An online call that reached the server.** The kept action carries the operation id of its online call. That call's hash holds no captured time, so the outbox's send of a recorded call meets the idempotency conflict; the conflict itself proves the id is recorded, also when the online call committed a moment before, so the server asks once more as the online call asked, and the ledger replays the first result at the online call's own time. A different action under the same id stays `idempotency_conflict`, and another organization's caller learns nothing of the first result.
- **Whose events.** The envelope names no person, so the device alone keeps one person's events out of another's session. A tab sends only for the person and organization its page was rendered for, and only while the browser's session is that person's, checked before every send. Another tab's wipe signal ends a tab's hold until it loads again, and a tap there then waits behind the person's events instead of going online. A tab learns of an action another tab kept and sends it. Two tabs acting within the same seconds can still send a later action before an earlier one whose online call is open; the server then refuses or conflicts the earlier event, the clock shows it, and the person files the audited correction or deletes it (the lead's decision). A sign-out asks only about the signed-in person's own events, in every organization. Another person's events stay on the phone, unsent and shown to nobody, until that person signs in there again.
- **No wipe.** The outbox sits in an IndexedDB database of its own, which the wipe never names. A sign-out and an organization switch first send, then name what is left and offer to send, to discard or to stay. They go on only when nothing is unsent. A check that cannot load or cannot read the device keeps the session and says so with a reload, because a tab left open across a deployment may hold code that is gone. „Verwerfen“ deletes only what the question named; work kept since then is asked about anew. From a sign-out's or switch's last check until its wipe, no tab keeps an action, so the check sees all the session leaves. A deletion waits for a send in flight; only in a browser without Web Locks, which no supported browser is, can it overlap another tab's send, and then the server's record wins and shows on the next refresh, changeable only through the audited correction. A device whose storage fails says so, and its clock actions go online while it has signal.
- **How long.** The owner accepted on 2026-11-12 (OQ-4, werk-flow/werkflow-planning#22): an unsent event counts as waiting for 7 days after its captured time, one device constant. After that it shows „Nicht übertragen“ and is deleted only when the person confirms it. The device still sends it on its triggers: the limit that decides is the server's.
- **What the phone holds.** For each event: its operation id, captured time, action, activity kind and job id, and the person and organization. For the chain: the clock the server last confirmed, without job, customer or project names. The page without signal therefore names a running job only as „Auftrag“.
- **The page without signal.** It knows no session, so it fails closed: it shows a clock only when exactly one was kept under the current wipe signal, and none after a sign-out, a switch or a visit to a login page. It captures and never sends; the app sends once it loads with signal and knows who is signed in.
- **Triggers.** The app start, `online`, „Jetzt senden“, and each kept action, which is tried at once because a phone can be wrong about having no network. A return to the visible app is no trigger: that listener belongs to the Realtime provider alone (client freshness contract rule 2). The runner's code loads at the app start only when a localStorage hint says the device may hold unsent work.

Every path that keeps, captures, takes in, sends, discards, corrects or ends a session holds these invariants:

1. **A tap.** Before any call, the action is on the device: in the static kept store under its operation id, marked in flight while its online call is open, until the server answered. A call that fails keeps that entry as the kept action; it is never removed and kept anew.
2. **New actions.** One check decides whether a page may keep a new action: its wipe signal is the shared one, and no session end is making its last check (`mayKeepUnder`). The static keep, the write before an online call and the page without signal ask it; a take-in of an action kept before does not. A tap goes online only when no kept action waits that the outbox has not taken in; otherwise it is kept behind it.
3. **Taking in.** Only the outbox code takes a kept action in, in tap order, one tab at a time. It leaves an in-flight entry to its page while the call's lock is held or the entry is younger than ten seconds (two minutes without Web Locks), keeps every later action behind it, and looks again by itself. An action this version cannot read is a stop too: nothing behind it is taken in or sent before it. One person's record the outbox cannot read fails closed for that person only. A key goes only after the outbox holds the action and the start-up hint is written. An id the outbox recorded is never taken in again.
4. **Sending.** One chain per person and organization, in order, one request per event, only for the tab's holder and under the verified session's token.
5. **A session end.** It counts every event of its scope in the outbox and every kept action behind an open online call, also one it cannot read, and fails closed when it cannot read the device: it asks, it never answers that nothing is unsent. Its question opens before any send, and „Abbrechen“ keeps the session while a send stalls. It puts up a barrier of its own before its check, renews it each minute while the flow runs, checks again when it finds the barrier lapsed, and lifts only that barrier on every exit; the wipe that ends a session lifts all. Whatever an ordering leaves on the phone after a session ended, the page a sign-out lands on says that unsent time waits, without names or times, until its person signs in and it is sent.
6. **A discard or deletion.** It removes exactly the ids its question showed when it opened, after a send in flight and after an open online call among them answered; anything newer stays and is asked about anew.
7. **A cleanup after a correction.** It deletes only what the form saw when it opened: that session's operation ids, on that day, and only for a request of the holder's own time. A session another tab settled or kept while the form was open stays.

## Amendment 2026-11-12: the time outbox after review

Decided for werk-flow/werkflow-planning#319 on its outside review. Where the amendment above differs, this section wins.

- **Keeping an action.** Each kept action has a localStorage key of its own, so two tabs never overwrite each other's action, and the outbox takes them in by the time of the tap. The time of the tap is taken before the online call, so a call that fails late changes no recorded time. A page keeps only under the wipe signal its person started with: after a sign-out or switch in another tab it keeps nothing more.
- **Unknown until checked.** When the device held unsent work at a page's start, every new action goes behind it until the outbox has shown what waits, also when the outbox cannot load without signal. No new action reaches the server before older ones.
- **Unreadable work.** A kept action this version cannot read stays kept, and the check before a session ends fails on it with its reload, instead of answering that nothing is unsent.
- **After the last answer.** When the last event of a chain was recorded, the outbox keeps that answer for an action a page kept behind the chain and the outbox takes in later.
- **An online call that reached the server.** `idempotency_conflict` for an event tried online first is never counted as recorded. Since the server replays the same action (the amendment above), the answer means a different action under the id: the chain stops as a conflict, and the person checks the clock, then deletes the kept events or files a correction.
- **Another organization.** An event for an organization that is not the active one, as after a switch in another tab, waits instead of failing; the server still refuses it under any other organization.
- **Whose events.** A session that cannot be read sends nothing. Another tab's wipe ends a tab's hold also while it reads the outbox. A page without a hold, such as the password reset, sends the session person's chains; the server accepts only the active organization's.

## Amendment 2026-11-12: what a sign-out and a switch ask about

Decided for werk-flow/werkflow-planning#319 on the lead's review.

- **Sign-out.** It ends the person's session in every organization, so it names the person's unsent events of every organization. „Jetzt senden“ sends only the active organization's; the server refuses the others there, and they stay waiting. „Verwerfen“ deletes the person's events of every organization after its confirmation. „Abbrechen“ deletes nothing and keeps the session; the person can switch to the other organization, whose page sends them.
- **Organization switch.** It leaves only the active organization, so it names and sends only that organization's events. „Verwerfen“ deletes only those. The other organizations' events stay untouched and are sent once the person works there.
- The question's seam takes the scope (`UnsentScope` in `lib/field-sync/device/unsent-work.ts`); a source that ignores it answers for the whole session, which asks more, never less.

## Amendment 2026-11-12: stored records and the stops they make

Decided for werk-flow/werkflow-planning#319 on its sixth review and the lead's decision on the stored format. It adds an eighth invariant to the time outbox's seven and sharpens the third and the fifth.

3. **Taking in**, sharpened. An action this version cannot read stops more than the take-in: nothing tapped after it is captured into the outbox or sent, and a new tap waits kept behind it.
5. **A session end**, sharpened. A flow that finds its barrier lapsed checks again even when a later renewal stood the barrier again: another tab may have kept an action while it lapsed.
8. **A stored record.** A record an earlier version wrote is always readable. Kept actions and outbox records have formats of their own with a `version`, not the live clock's type (`lib/field-sync/device/stored-clock.ts`). Reading ignores fields it does not know. A record of a newer version is a stop. A change that removes or reinterprets a field raises the version and adds a reader for the earlier one; `lib/field-sync/device/stored-records.test.ts` pins each version 1 record.

## Amendment 2026-11-12: a late chain of a session that still runs

Decided by the lead for werk-flow/werkflow-planning#319. A stopped chain whose events belong to a session the server still holds open offers no correction: an approved addition plus the later end of that session would count the time twice. The phone shows the captured times and the order that counts them once (note the times, delete them, end the running session through the clock, then file the correction), as a forgotten clock-out is settled today.

## Amendment 2026-11-12: stored records stay readable

Decided by the E7 lead for werk-flow/werkflow-planning#402. It extends the stored-record invariant of the time outbox to report drafts: a draft record of an earlier version is always readable by every later release, and a record a release cannot read is never sent, shows to its person and stays on the device until that person deletes it; the golden records beside the draft store's reader (`lib/field-sync/device/draft-store.golden.json`) are the mechanism (Tier 2).

## Amendment 2026-11-13: the device test matrix, run

Recorded for werk-flow/werkflow-planning#321. The no-signal visit (flow `E7-F01`) ran by hand on the matrix's devices with a synthetic organization: today's assignment loaded with signal, signal lost, time recorded, a report saved on the device, a restart, the office changing the instruction and blocking the job's start, and the signal back. The browser group `audit:security:offline-visit` proves the same journey at 375 px in Chrome emulation.

| Device | Install | How "without signal" was made | Result |
| --- | --- | --- | --- |
| Android emulator, Chrome, Android 17 | "Add to Home screen", "Install": a launcher icon with a Chrome badge that opens standalone; no WebAPK was minted | Airplane mode plus removing the `adb reverse` forwards: airplane mode alone leaves `localhost` reachable through the adb tunnel | Pass: the offline pack and the offline clock after a restart, two photos from the emulated camera kept with the draft, with signal the recorded actions once at their captured times, the job switch as „Konflikt“ with the office's reason, the changed instruction, the report as one revision with two photos |
| iOS simulator, Safari, iOS 27.2 | "Add to Home Screen", opened from the Home Screen, signed in inside the web app | The local app server stopped: the simulator's airplane and Wi-Fi switches change only its status bar. This is "server gone, radio up", not real signal loss | Pass, except photos: the same states as on Android; the report arrived as one revision without photos |
| Mac Safari | — | — | Not run: no tool in the agent session drives the Mac's own Safari without acting in the owner's browser profile |

Differences from the matrix and the iOS limits table above:

- **The camera.** On the iOS simulator the photo input opened the system camera, which shows no picture and takes none; because the input asks for the camera, iOS offers no photo library. The matrix already lists the camera as unprovable there; the photo step stays proven by Android's emulated camera, the browser group and a real iPhone.
- **Offline through the host's network.** Neither device loses the app when the host or the device switches its network: Android reaches `localhost` through adb, and the iOS simulator through the Mac's loopback. A run cuts the tunnel (Android) or stops the server (iOS) instead.
- **Restart.** Android: a Chrome process restart, then the home screen icon. iOS: the driver cannot close a Home Screen web app, so the restart is the web app's own reload when it is opened again; it loaded the offline page from the service worker.
- **„Wartet auf Netz“ in the dock.** On iOS the dock showed the plain static mark: without the server the outbox view's code could not load. Android showed the badge. Both name the waiting state.

## Amendment 2026-11-13: the build writes the shell's version

Decided for werk-flow/werkflow-planning#408. A phone replaces its offline shell only when the service worker changes, and a version bumped by hand had already been missed in a release.

- **The build sets the version.** Every production build gives the worker its own version, so nobody bumps one by hand.
- **A new commit replaces the shell.** Each deployed commit installs a new shell cache, and the new worker's activation removes every other `werkflow-` cache, the previous shell included.
- **A redeploy keeps it.** A redeploy of the same commit keeps the version, so phones keep their shell. A local production build (the test server, CI) gets a new build id on each run, and with it a new version.
- **No id, no build.** A production build without a build id fails instead of shipping a changed shell under an earlier version.
- **Rejected: a recorded hash of the shell's inputs, checked in CI.** Its line would change with most product PRs, and parallel PRs would invalidate each other's green runs.

[Security](../technical/security.md#browser) and the code own the paths, the delivery headers and the cache deletion at a session end.

## Amendment 2026-11-13: a session end asks about report drafts

Decided for werk-flow/werkflow-planning#403. The report drafts register with the unsent-work seam and the sync runner beside the time events (`lib/field-sync/device/registrations.ts`). It replaces the report draft amendment's sentence that sign-out and organization switch reach drafts through the unsent-work source; how they do is below. The time outbox's invariants hold for drafts as follows.

- **1 to 3, a tap, new actions, taking in.** They do not apply: a draft is stored as it is typed, in its own store, and no draft waits outside it. The session-end barrier does not stop a draft change. A draft written after a session end's last check stays on the phone, and the page the person lands on says so (point 5).
- **4, sending.** „Jetzt senden“ in the question sends the person's drafts of every organization they hold drafts in, the page's organization first, under the drafts' own queue and Web Lock. It also sends a draft unchanged for 7 days, because the person asked. It never sends a lost-access draft, a refused one, an incomplete one, or one open in this tab's editor. A tab whose page named no draft holder sends for the person of the browser's session while no wipe signal and no page of another person came since; the server still refuses another person's session. When another organization is active, the server answers `organization_mismatch` and writes nothing: a draft this send sealed is unsealed again, and a draft sealed before stays sealed, since an earlier attach may have arrived.
- **5, a session end.** It counts every draft of its scope: readable or not, lost-access and past the 7 days included. The scope's person is the page's draft holder, else the person of the browser's session. A sign-out asks about every organization. A switch asks about the page's organization, or about every organization when no page named one: more, never less. A check that cannot read the draft store or the session fails closed. The question names each draft by its title, kind, photo count and last change, and by its job's label when the phone holds that job in today's snapshot; when the phone cannot read that snapshot, the question still lists the drafts and says that the job names could not be loaded. It never shows a draft's text. A lost-access draft is named „Kein Zugriff mehr, wird nicht gesendet“, and a record this version cannot read is named „Nicht lesbar“. The page a sign-out lands on reads the drafts' device mark beside the time mark and names only the kinds of work that wait: „Auf diesem Gerät liegen noch nicht gesendete Zeiten und Berichtsentwürfe“, or one of the two.
- **6, a discard.** It deletes exactly the drafts the question showed, each in the state it was shown (its id and last change), and the unreadable records it showed, each in the state it was shown (its id and a digest of its whole stored record, a photo by its size and type, since this version reads no change time from it), in one transaction of the draft store. It waits for a draft send in flight in this tab and in every other. A draft changed or written since the question opened, and every draft outside the scope, stays and is asked about anew.
- **7, a cleanup after a correction.** It does not apply.
- **8, stored records.** The record format is unchanged; the question writes no draft.
- **Without signal.** The question's code is a lazy file that the service worker does not keep. A phone that never loaded it cannot ask without signal: the session end fails closed and keeps the session, as for time events (`lib/ui/session-end-offline-check.test.ts`). werk-flow/werkflow-planning#407 decides how the code reaches the phone.

## Amendment 2026-11-13: report drafts at a session end after review

Decided for werk-flow/werkflow-planning#403 on its outside review. Where the amendment above differs, this section wins.

- **4, sending under the session's claim.** A refused photo upload under that claim says nothing about the draft: it ran under the active organization, which may not be the draft's. The draft waits and is never marked „Kein Zugriff mehr“ from there. A holder a page of the tab named before another tab's wipe no longer counts against the session's person. The send reads the wipe signal once, before its first organization, so a session replaced during one organization's send stops every later organization before its upload.
- **6, a discard and an online save.** An online save of a sealed draft is a send in flight: it holds the drafts' turn from its request until its unseal or its device cleanup, so a discard in any tab waits for its answer. The wait is bounded at 10 seconds. A discard that reaches the bound deletes nothing, the question says that something is still being sent, and „Abbrechen“ keeps the session. A question that opens while such a save hangs shows its stalled send with „Abbrechen“. In a browser without Web Locks, which no supported browser is, the turn holds only within the tab, as for time events.
- **5, the landing page.** It follows another tab's change of either device mark, so a draft stored after the page loaded is named too.

## Amendment 2026-11-13: a draft's save takes its turn before its seal

Decided for werk-flow/werkflow-planning#403 on the second round of its outside review. It sharpens point 6 of the amendment above.

- A save of a report draft takes the drafts' turn before it seals the draft, and keeps it through the online save and its cleanup, so a discard in another tab never falls between the seal and the request. A draft with photos leaves the turn before its own send, which takes the turn itself.
- The save waits for the turn at most 10 seconds, as a discard does. When the bound passes first, it seals and saves nothing, never runs later, and says that a transfer is still running; the form keeps its input. A save whose turn began always finishes.
- A discard runs the sources in their order, time events first. When the drafts' wait reaches its bound after the time events were deleted, the question lists what is still unsent and says that what it lists is not deleted; it never claims that nothing was.

## Amendment 2026-11-13: an approved correction is recorded time

Owner decision for werk-flow/werkflow-planning#447. The person's last recorded time, before which a captured event is `conflict` with `version_conflict`, includes the time of every current approved `Zeitkorrektur`. A late clock-in captured inside hours the office already approved is refused on the phone as „Konflikt“, so the hours never count twice.

## Amendment 2026-11-14: a discard waits only for what it deletes

Decided for werk-flow/werkflow-planning#407. It sharpens the time outbox's invariant 6.

- **Sends.** Each chain, one person's events in one organization, has a lock of its own. A discard or deletion waits only for a send of a chain that holds an event it deletes, never for another person's or organization's. Each also holds the one lock every chain shared before, in shared mode, so a tab open across a deployment, which still takes that lock alone, never sends or deletes beside this version.
- **Open online calls.** A shown action still in the kept store, behind an open online call or a stop, is deleted there. It waits only for its own online call, never for another action's.
- **A stop that appears after the question opened.** It no longer fails „Verwerfen“. What the question showed goes, the stop stays, and the question names it as work that came after the question.

## Amendment 2026-11-14: the shell requests send the origin's cookies

Decided for werk-flow/werkflow-planning#22 after the real iPhone run (OQ-5, step 9): on staging the installed app, opened cold without signal, showed Safari's own offline page. Staging sits behind Vercel Authentication, which answers every request without its `_vercel_jwt` cookie with a redirect to Vercel's sign-in. The worker fetched its shell without cookies and refused redirects, so its install failed and no worker served the start. Production has no Vercel Authentication and was not affected.

- **The shell requests send the origin's cookies** (`credentials: 'same-origin'`). The offline page and the build files answer the same bytes for every request: the page is prerendered, and `proxy.ts`, which reads and refreshes the session, never runs on a shell path, so no answer sets a cookie. A rule test pins the proxy's paths (`lib/security/service-worker.test.ts`).
- **The worker refuses a personal answer.** A redirect, a status outside 200 to 299, or an offline page marked `private` or `no-store`, as Next.js marks a page rendered for one request, fails the fill; the cache keeps nothing of it.
- **Rejected: a Vercel setting.** Turning Vercel Authentication off for staging exposes a preview of unreleased work; a bypass secret in the worker is public in its script.

## Amendment 2026-11-14: the network's return ends a send that hangs

Decided for werk-flow/werkflow-planning#407. A time event's send that left in a dead spot, where the phone reports a connection that carries nothing, can go minutes without an answer. One pass of the sync runner sends at a time, so every later trigger, `online` included, waited behind it, and the clock showed „Wird übertragen“ with nothing leaving.

- **The return ends it.** Every `online` ends the time event sends still in flight on the page, and the pass after them sends the chain's first event again, unchanged. The server records an envelope once, so a request that arrived before it ended is answered `replayed`. The next event still goes only after the server's answer for the one before it.
- **A deletion** waits for the ended send as for any other. A request that reached the server before it ended is a send whose answer was lost: the server's record wins and shows on the next refresh.
- **Open: report drafts.** A draft's attach request and its photo uploads do not end on `online` yet. One that hangs still holds the pass, and the time events behind it.

## Amendment 2026-11-16: a report draft's send ends when the network returns

Decided for werk-flow/werkflow-planning#407. It closes the open point of the amendment of 2026-11-14: a draft send that hung in a dead spot held the sync runner's pass, and with it the time events behind it.

- **The return ends it.** On every `online` the draft sender ends its requests still in flight, the attach request and the photo transfer, and sends again. The runner's pass waits on the draft sender, so the time events behind a hanging draft send leave in the pass after it.
- **An ended attach is no answer.** The sealed draft waits and goes again under the same operation id. The server records an operation once, so a request that arrived before it ended is answered `replayed`.
- **An ended photo upload is an interruption.** The draft waits, and the photo goes in the next send.
- **The sender owns its signal.** It does not use the runner's: a job page carries no runner code at start, and loading it lazily costs the job open a request or bytes it has no margin for.
- **Open: the upload's ticket and registration.** They are Server Actions, which take no abort signal yet. One that hangs still holds the send until the browser ends it.

## Amendment 2026-11-14: the offline page loads every file from the shell

Decided for werk-flow/werkflow-planning#22 after the iPhone re-test of the cold start: the installed app opened WerkFlow's offline page, but showed „Gerade kein Netz“ instead of the stored day, a broken logo, and an „Erneut versuchen“ that did nothing. The worker answered a page's files from its shell only when it remembered answering that page with the fallback, or when the device reported no network. A cold start can leave it neither: iOS may stop the worker between the navigation and the page's file requests, and the phone may still report a network. The files then went to the dead network and the page's script never ran. Vercel also names each image of `public/` with the deployment's query (`?dpl=…`), which the shell stores without it, so the logo missed the shell in any case.

- **A shell file comes from the shell, for any page.** A request for a build file (`/_next/static/…`, named by its content) or an image of `public/` is answered from the shell when the shell holds it, matched without its query, and from the network otherwise. Every other request goes to the network untouched; the cache still holds only what the worker fetched itself.
- **„Erneut versuchen“ works without the page's script.** It is a form that reloads the opened address. With the script it shows its spinner at once, asks the server for the manifest with a `HEAD` request the worker never answers, reloads into the app on any answer, and otherwise says in place that there is still no signal. The `online` event runs the same attempt, also while the page shows the stored day, so the app replaces the page once the server answers. A phone reports a network before the network carries requests, so after `online` the page checks again for about 15 seconds while the phone still reports one; the button shows only its own check, so it never blocks a tap. The page's start checks once when the phone already reports a network, because the signal can return before the page listens; after a reload that came back to the offline page, the start waits 30 seconds, so a flaky signal never reloads it in a loop.
- **Not proven off the phone.** Playwright's WebKit and Chromium hydrate the cold-started page with the earlier worker too; which of the two signs the iPhone lost is not reproducible there. Only a real iPhone confirms the cold start.

## Amendment 2026-11-14: one guided correction for a late chain of a session the server holds

Decided for werk-flow/werkflow-planning#404. It replaces the order of the 2026-11-12 amendment "a late chain of a session that still runs" for a chain whose first correction day holds a captured end.

- **What the correction is.** An `edit` of the session's segment that replaces the end the server recorded with the captured end. It is never an addition, so the span counts once: as the approved edit. An edit of an end on a segment that runs over several days ends it there, and its later days go (`mergeCorrectionProposal`).
- **The order.** (1) A session that still runs ends online with `end`, at the server's time, and the flow says so; a session the server moved to recovery ends with `recover_end`. Nothing of this step is kept on the phone. (2) The phone reads the person's entries and opens „Zeit korrigieren“ on the last end of the segment its kept clock showed running when the chain began, if that segment ran past the captured end, with the captured end prefilled. Never another segment: another device may have ended the session and started another. A chain whose kept clock names no segment keeps the 2026-11-12 order. (3) The events the correction covers leave the phone only when the form reports a filed `edit`. A request of another kind, which the form lets the person choose, leaves the recorded end as it is, so the events stay and the phone says so.
- **Failures.** A refused or lost end, a failed read, or no matching segment keeps every event and names the step. A session that ended after step 1 goes on at step 2.
- **Without a captured end** the phone keeps the 2026-11-12 order.

## Amendment 2026-11-15: the guided correction covers only a late end

Decided for werk-flow/werkflow-planning#404. It narrows the amendment of 2026-11-14 "one guided correction for a late chain of a session the server holds".

- **Only the end.** The guided correction covers a chain whose first correction day holds the session's end and nothing before it. Its one `edit` replaces only the recorded end, so a switch before that end, such as a „Pause“ and its return to work, would be dropped, and its break would count as work once the events leave the phone.
- **Every other chain of such a session** keeps the order of 2026-11-12, where the person sees every captured time and files the correction by hand.

## Amendment 2026-11-14: what the clock shows while the connection changes

Owner requirement (werk-flow/werkflow-planning#22): a connection change never shows an older clock state, not even for a moment on the way to the server's answer. It changes what the clock shows, never what is recorded. `lib/field-sync/device/shown-clock-rule.ts` owns the rule and `shown-clock.ts` holds it across renders; the clock's provider and dock read only from them.

- **The person's own tap shows at once.** A kept action's echo stands apart from the server's clock: a clock read while it waits never replaces it.
- **The server's answer settles.** When the phone's unsent actions settle, sent or stopped, the clock keeps what it showed until a clock read that started after that moment answers. Then the server's state, and a stopped chain's badge, show in one step. A read that fails with signal shows its failure in the clock's place, also once the signal goes again, and never promotes the server's older clock; a read that fails without signal is no answer. The clock reads again when the signal returns. While it waits with signal, which is short, no clock action starts. Without signal, the clock stays usable from the state it shows: a tap goes into the outbox like any offline tap and goes on from what the sent actions left, and a wrong guess stops the chain with its badge and correction path.
- **One calm marker.** „Wartet auf Netz“ while actions wait without signal, „Wird übertragen“ while they wait with signal or their answer is due, „Ohne Netz“ for a confirmed clock without signal. The phone's own report of its network decides the words, never the state shown.
- **A start that may hold unsent work** shows no clock until the outbox answered, so the server's clock from before the unsent actions never shows, and no clock action starts before then: an action is built only from a clock the person sees. When the outbox's code cannot load, or the device store does not answer within one bounded wait, the clock's failure shows with a retry that asks the outbox again.
- **Today's view** has no state of its own that the connection changes: the page without signal reads the stored day once, and the prerendered no-signal page stands until that read answers, because it must work without its script.

## Amendment 2026-11-17: an unreadable clock record set aside

Decided for werk-flow/werkflow-planning#407. It adds a way on from a kept clock action this version cannot read, besides its deletion. It sharpens the time outbox's invariants 3, 5 and 6.

- **Set aside.** The clock offers „Beiseitelegen“ on an unreadable stop. The record moves, unchanged, from the kept store to a set-aside key of its own (`kept-clock-actions.ts`), outside the prefix every take-in reads, and stops nothing any more: the person's later taps are taken in and sent as their own chain. An action whose online call may still run stays a stop, because its page may still record it or keep it again.
- **Never sent.** No version takes a set-aside record in or sends it, also a later one that can read it: it would reach the server after the taps that followed it. Its time counts once: the server's record stands, and the person files the audited correction when time is missing.
- **Kept and shown.** A set-aside record stays on the phone and shows in the clock with its tap time until its person deletes it. „Für den Support kopieren“ copies its key and stored record, which hold ids and times and no names.
- **Deletion.** The clock's „Löschen“ and a session end's discard delete exactly the set-aside records they showed. A session end names them, so no session ends over them unasked. The wipe never names them, as it never names the kept store.

## Amendment 2026-12-03: selecting an organization with a request header

Field-sync v1 accepts `X-WerkFlow-Organization` with either authentication method. A present header takes precedence over the organization cookie, so the device's selection does not depend on browser state. Without the header, cookie selection stays unchanged.

The header is a UUID hint, never permission. The server selects it only among the caller's current memberships, otherwise falls back to the first current membership. With no current membership, the request answers `403` with `rejected / forbidden`. An empty, malformed or repeated header answers `400` with `rejected / invalid`.

The envelope's and `today` query's `organizationId` still only check the selected organization. A mismatch answers `rejected / organization_mismatch`; neither can switch it. No kind, outcome code or read shape changes.

## Amendment 2026-12-03: the contract moves into a workspace package

Decided for werk-flow/werkflow-planning#693, so the native app ([decision 0013](0013-native-mobile-app.md#monorepo)) reads the same contract as the web device code. It changes no field, kind, outcome or code.

- **Where the contract lives.** `@werkflow/contracts` (`packages/contracts/`) owns the operation envelope, the operations address, the v1 kinds, the outcome classes and codes, and the today snapshot's JSON shape (`packages/contracts/src/today.ts`, formerly `lib/field-sync/today-snapshot.ts`). The route handlers and the web device code import them from there.
- **Still in the web app.** The payload schemas of `time.transition` and `work_artifact.draft` stay beside their replay modules under `lib/field-sync/` until the time and Arbeitsnachweis types they build on are in packages.

## Amendment 2026-12-04: reading a job's field work pack

`GET /api/field-sync/v1/jobs/{jobId}` reads the assigned caller's field work pack through the web page's domain readers. Its shape lives in `@werkflow/contracts/work-pack`. It carries no prices, costs, coworker internal drafts, document bytes, storage paths, or URLs. Document names open online through a separate read.

Every list has an explicit bound and an overflow flag. A source that cannot be read completely fails the request, never becoming an empty list. `confirmedAt` is the server's read time. `validUntil` is the next Berlin midnight, except while the caller has an open time session on that job: then it is the later of midnight and the session start plus 24 hours. This is the one exception to the day rule, as accepted in decision 0013.

The response is private with `no-store`. Its content version is its ETag; unchanged content answers `304`, after authorization. Read time does not change that version. A read has no operation id or replay outcome.

## Amendment 2026-12-04: reading the caller's own time

`GET /api/field-sync/v1/time?from=&to=` reads the caller's own time entries for a range of Berlin dates and their own Zeitkonto, as the employee's `Verlauf` and `Zeitkonto` pages show them, through the same readers. Admin and Büro also read only their own time here. The shape lives in `@werkflow/contracts/own-time`.

- **Range.** `from` and `to` are Berlin dates in order, at most 62 days with both ends included. Any other range answers `rejected` with `invalid`. No other query value widens the read.
- **Entries.** Each entry has its approval `status`, the open `Zeitkorrektur` that would change it, and `inClosedPeriod` when a closed period holds its day. The device never computes a Berlin date for that.
- **Zeitkonto.** As on the page: the balance, the caller's months among the organization's newest 24 calculated months with a flag when the organization has older ones, and the newest 50 account events with a flag for older events.
- **Freshness.** A source that cannot be read completely fails the request with `retry` and `unavailable`, never as an empty list. The response is private and `no-store`. Its content version is its weak ETag, and unchanged content answers `304` after authorization. Read time does not change that version. A read has no operation id or replay outcome.
- **Device.** The read adds no exception to [device data](#device-data).

## Amendment 2026-12-04: an operation waits for its recorded person

The v1 envelope accepts an optional UUID `actorUserId`, the person who recorded the operation. For every named kind, the server compares it with the authenticated cookie or bearer caller before running the kind. A mismatch writes nothing and answers `retry` with `unauthenticated`, as the report draft's author check does. The device keeps the work for its person. An omitted hint preserves earlier clients' behavior.

The web time outbox and report draft sender name their stored holder in this field. It is a server safety net beneath the device's binding of each send to its person, organization and session generation ([0013, a shared phone](0013-native-mobile-app.md#a-shared-phone-each-send-is-bound-to-its-person)). It grants no permission and changes no payload or idempotency hash. Identity and attribution still come from the authenticated caller. The route boundary and sender tests enforce this at Tier 2.

## Amendment 2026-12-05: a job photo's upload ticket and registration

Decided for werk-flow/werkflow-planning#714 (review point A5, agreed with E16 on werk-flow/werkflow-planning#692). It replaces "an upload endpoint for the native client waits for V2" in the report draft amendment. [Document storage](../technical/document-storage-and-access.md#upload-flow) owns the key and the claim.

- **Id and key.** The device creates a photo's document id once. The server derives the one key of that id from the organization, the id and the caller, never from a device file name. The job is checked at the ticket and again at registration, but is not part of the key: the state read names only the id.
- **Ticket.** `POST /api/field-sync/v1/uploads` takes `{ documentId, jobId, contentType, sizeBytes }` and answers `{ documentId, uploadUrl, contentType, expiresAt }`: a PUT signed for 30 minutes with the content type and the declared size pinned, so storage refuses a body of another length. A photo is JPEG, PNG, HEIC, HEIF or WebP within the document size limit. The caller uploads on the job as on the web: an employee only on an assigned job. The first ticket of an id claims it for the caller, written only where no claim is, so of two people racing for a new id one holds it. A later ticket signs the same key again and writes no bytes. A registered id of the caller, by the same proof as the state read, answers `409` with `idempotency_conflict`, an id another person claimed `403` with `forbidden`, and a job outside the organization `404` with `not_found`.
- **State.** `GET /api/field-sync/v1/uploads/{documentId}` answers the caller's upload of the id: `none`, `reserved` (a ticket, no bytes), `uploaded` (bytes not registered) or `registered`. Another person's id answers `403` with `forbidden`. The claim says whether the caller holds the id and whether it registered; storage's head of the staging key decides between `reserved` and `uploaded`, never a size the device sent.
- **Kind.** `document.register` carries `{ documentId, jobId, uploaderId, fileName }` (`@werkflow/contracts/uploads`) and registers the photo through the web upload's core: the same checks, copy and database function. The photo becomes a document of the job in the category „Fotos“.
- **Once per id.** The document id is the idempotency key; no operation record is stored. The first registration records a digest of its job and file name and its time in the claim, again only where none is; the claim is marked registered once the database confirmed it. A resend with the same job and file name answers `replayed`, also after the job, the assignment or the document went: the claim outlives the document. A registration that committed without its mark is still found, by its first version's key while the document exists and by the audit event of its permanent deletion afterwards. So a permanently deleted photo answers `replayed`, which ends the resends, and never registers again. Another job or file name answers `rejected` with `idempotency_conflict`, and so does an id another document holds, of this organization or another (document ids are unique across organizations).
- **Refusals.** Another person's session answers `retry` with `unauthenticated`, as the draft kind does. No claim or no bytes at the key answers `retry` with `upload_missing`: the rest of the batch waits, so a draft naming the photo never goes before it, and the device uploads, then sends again. A lost assignment or another person's id answers `rejected` with `forbidden`. A read that cannot complete answers `retry` with `unavailable`, never "not registered". A `retry` keeps the staged bytes for the resend. A registration the server refuses for good (the job, the assignment, the file size, or an id another document holds) removes them. A refusal before the registration starts leaves them: another job or file name for an id keeps the bytes for the first request's resend, and another person's claim never touches that person's bytes. A job the organization does not hold, deleted or never there, answers `rejected` with `not_found`.
- **New codes.** `not_found` and `upload_missing`. The web device never sends `document.register`, since it uploads through the document Server Actions, so it receives neither; the native client owns their copy.
- **Drafts.** A registered photo is an undeleted document of the job that the caller uploaded, so `work_artifact.draft` accepts it unchanged.

## Amendment 2026-12-10: recent material and online catalog search

Decided for werk-flow/werkflow-planning#716. The phone can keep the caller's recently taken or used articles alongside the planned material on the work pack. Catalog search requires a connection. The phone binds the recent list to its user and organization and clears it when it clears the work pack on sign-out, organization switch or revoked access.

- `GET /api/field-sync/v1/material/recent` answers with active articles from the caller's recent takes and uses, newest first. It reports `overflow` when more articles match than the phone can keep or when the booking read exceeds its limit.
- `GET /api/field-sync/v1/material/search?q=&cursor=` searches active articles by name, SKU, manufacturer or barcode. Send `nextCursor` with the same query to continue. Start a new search without a cursor when the text changes. A null cursor in the answer marks the end.
- Both reads resolve the caller and current role before reading the active organization. A named organization outside the caller's memberships is refused. Article details come from the web picker. The answers include stock at active Lager. Supplier and billability details are office-only. Prices and booking costs are absent for every role. Both reads use private `no-store` and weak ETags.

## Amendment 2026-12-10: the database refuses a permanently deleted photo

Decided for werk-flow/werkflow-planning#835. It closes the race the photo amendment left open: a resend whose check found no earlier registration, and that reached the database only after the first send committed and an Admin permanently deleted the photo, registered it again.

- **The database is the gate.** `finalize_document_upload` refuses a document id whose permanent deletion committed in the organization, with `already_finalized`, the answer for an id a registration took. It and `permanently_delete_document` take one lock per document id, so a registration that starts while the deletion runs waits for it and is then refused. The check and the insert run in one transaction.
- **Answers stay.** The server tells the caller's photo from another document by the deletion's audit event, as before: a deleted photo of the claim answers `replayed`, another document's id `rejected` with `idempotency_conflict`. That read only chooses the answer.
- **The deletion read has no time bound.** An index of permanent deletions by organization and document id serves it. The claim keeps its digest and time, and a resend compares only the digest, so a claim stays readable by this release and the previous one across a deploy or a rollback.
- **The web's upload** gets the same refusal when its finalize reaches the database, and answers it as a saved upload. A web finalize whose staged bytes are gone still answers `file_missing` before the database, as before.

## Amendment 2026-12-09: the phone files its own correction request

Decided for werk-flow/werkflow-planning#715. This replaces "A field sync kind for correction requests, which the native client needs, waits for V2" in the [late events amendment](#amendment-2026-11-09-late-offline-time-events-need-the-users-correction-request). The `Zeitkorrektur` a `correction_required` answer offers is filed through this kind on the native client.

- **Kind.** `time.correction_request` files one `Zeitkorrektur` of the caller's own recorded time for the office to decide. Its payload is the web action's input without the organization and the operation id: the subject's employee record, the correction kind, the reason, the source or calendar boundaries, and the proposed facts. The web's Server Action and the kind call one core with an established caller, so the same input files the same request.
- **Own time only.** The subject must be the caller's own employee record, for every role. A reassignment, another person's record, fact or source, and a foreign organization's record answer `rejected` with `forbidden`. Admin and Büro still file for others on the web.
- **Refusals.** A proposal whose before or proposed time lies in a closed period answers `rejected` with `closed_period`, before anything is written, on the web too. A source or timeline that changed after capture answers `conflict` with `version_conflict`. A proposal that breaks a correction rule answers `rejected` with `invalid`. A read that cannot complete answers `retry`. The kind's map names every refusal of the core, so an unmapped one fails type checking.
- **Idempotency.** The envelope's `operationId` is the request's operation id. The server stores a hash of the submitted content with it: the parsed payload and organization, never facts derived from recorded time, so an office change after the first send never makes a resend look new. The same id from the same person with the same hash answers `replayed`. Another hash, another person or another organization answers `rejected` with `idempotency_conflict`. An operation filed before the hash existed keeps answering `replayed`. The web action stores the same hash.
- **Not added.** No outcome code, no read and no envelope field. The payload schema stays beside its kind in `lib/field-sync/`, as the other kinds' do, until the activity selection it builds on moves into `@werkflow/contracts`; the package names the kind.

## Amendment 2026-12-09: correction request refusals the database settles

Decided for werk-flow/werkflow-planning#715 after review. It refines [the phone files its own correction request](#amendment-2026-12-09-the-phone-files-its-own-correction-request).

- **A coworker's fact.** A fact naming another person inside the caller's own request is a malformed proposal and answers `rejected` with `invalid`, as on the web. Another person's record, source or reassignment still answers `forbidden`.
- **A month closed during the send.** The database function backs the closed-period refusal: a new request takes the lock a period close takes and refuses a proposed time in a closed month with `period_closed`. A close and a request then see each other; the close refuses while the request is open.
- **An open request on the same source.** A new operation for a source another open request already covers answers `conflict` with `version_conflict`, never `retry`.
- **Only the filing answers a resend.** An operation id a withdrawal or a decision used answers `rejected` with `idempotency_conflict`.

## Amendment 2026-12-09: a deletion's recorded time in a closed month

Decided for werk-flow/werkflow-planning#715 after review. It narrows [correction request refusals the database settles](#amendment-2026-12-09-correction-request-refusals-the-database-settles).

- **Recorded facts count.** A deletion proposes no fact, so the database function checks the recorded facts of a new request too, as the application guard does. A request with either in a closed month answers `rejected` with `closed_period`.
- **The close's own rule is unchanged.** The close's pending-correction check reads proposed facts only. A pending deletion therefore does not hold a close, and its approval is then refused by the application guard. Changing the close is outside this issue.

## Amendment 2026-12-10: the correction request claims its operation id

Decided for werk-flow/werkflow-planning#715 with the E7 lead. It replaces the stored hash of [the phone files its own correction request](#amendment-2026-12-09-the-phone-files-its-own-correction-request), "Idempotency".

- **The claim.** The database function claims the operation id with the shared write attempt claim after its actor check, as every write function with a retry key does ([code quality](../technical/code-quality.md), "Write related rows"). Its request is the submitted content without the organization, the actor and the operation id: the subject's employee record, the correction kind, the reason, the source, the proposed facts and the calendar boundaries. The same request from the same person answers `replayed`. Another request or another person under that id answers `rejected` with `idempotency_conflict`, and the web shows the same sentence as before.
- **Earlier operations.** An operation filed before the claim existed has none. Its resend claims the id and meets the stored request, so it still answers `replayed`, and only to its own person.
- **A read that cannot complete.** A failed read of the subject's employee record or membership answers `retry` with `unavailable`, never `forbidden`.

## Amendment 2026-12-10: booking material on a job's line

Decided for werk-flow/werkflow-planning#717. The phone books a take, use or return of material, also without signal, through the cores of the web's material dialog (`lib/inventory/job-material-booking.ts`): the same checks, refusals and database functions.

- **Kind.** `material.booking` carries `{ action: 'take', jobId, lineId, itemId, newLine, locationId, quantity, note }`, `{ action: 'use', lineId, itemId, quantity, note }` or `{ action: 'return', lineId, itemId, locationId, quantity, note }` (`@werkflow/contracts/material`). Quantities count in the article's base unit. No answer carries a price or cost: a use snapshots the purchase cost on the server, as online.
- **Take.** A take names the article the device saw. With `newLine: false` it books on the existing line `lineId`; a line whose article the office replaced since then refuses it under the line's lock. Online, an assigned employee may also take an article the job never planned, which creates an unplanned line. The phone makes that line's id itself, as it makes an operation id, and sends it with `newLine: true`. A later use or return recorded offline names that line. A use and a return also name the article the device saw, and a line that holds another refuses them; a line's article changes only before its first take or return. A new line id that names any existing line, of the job, another job or another organization, refuses the take with `idempotency_conflict` and books nothing.
- **Once per operation id.** The envelope's operation id is the booking's retry key in the database function, which compares the booking under the id's lock: article, Lager, quantity, line, job and note. A resend of the same booking answers `replayed` and books nothing. Another booking under the id answers `rejected` with `idempotency_conflict`. An unplanned take claims its id with the request it carries ([write related rows](../technical/code-quality.md#write-related-rows)); a resend after the office edited the line's notes still answers `replayed`. The kind reads whether the id booked before it books, to choose `replayed`; a resend that overlaps its first send books nothing and may answer `accepted`, which the device handles as `replayed`: both mean sent.
- **Refusals.** An employee's booking on a job they are not assigned to, or on a project's own line, which stays with the office, answers `rejected` with `forbidden`. An Admin or Büro books as on the web. A job, line, article or Lager the organization does not hold answers `rejected` with `not_found`. The assignment is checked before the line's state.
- **Server state wins.** A line the office removed refuses a take and a use with `conflict` `office_changed`. A return of what it still holds books, as online, so the material comes back to the Lager. A line whose article was replaced, an article whose unit changed since the line's first use, and a take or return of an archived article or at an archived Lager also answer `office_changed`. A use of material already taken books also when its article was archived since, as on the web. An article's unit cannot change once a line names it (`unit_in_use`). A use or return beyond what the line took, and a take beyond the stock at the Lager, answer `conflict` with `version_conflict`: stock follows the online rule, nothing new. Each refusal books nothing. The device shows the server's line from the next work pack read.
- **No new code.** The kind uses existing codes only. The web device never sends it: its material dialog books online through the Server Actions.

## Amendment 2026-12-10: a correction request names the source version it was built on

Decided for werk-flow/werkflow-planning#883. It adds to [reading the caller's own time](#amendment-2026-12-04-reading-the-callers-own-time) and [the phone files its own correction request](#amendment-2026-12-09-the-phone-files-its-own-correction-request).

- **The read.** Each own-time entry carries `correctionSource`: the source a `time.correction_request` of it names (`kind`, `id`, and `factId` for a fact of an approved correction) and an opaque `version`. The version is the one a correction records for that source and the database compares when it files and approves a request: an approved correction's fingerprint, otherwise the last change of the entry or segment. The entries of one source share it. An entry without a source reads `null`.
- **The payload.** The payload's `source` may carry that `version`. When it does, the server compares it with the source's current version before it files, and another version answers `conflict` with `version_conflict` and files nothing. The database rechecks the version it receives under the source's lock, so a change between the two checks answers the same. A payload without `version` files as before.
- **An applied source.** Applying a correction leaves its source's version as it was: the raw entry's or segment's last change, or an earlier correction's fingerprint. So the database refuses a new request on a source an approved correction already applied, after it locked the sources, with `time_correction_source_already_applied`. The phone gets `conflict` with `version_conflict`. The refusal holds with or without `version`, on the web too, because the approval of such a request would always be refused with the same code.
- **A resend.** The version is part of the submitted content the claim compares. A resend of a filed operation goes to the claim and is not compared with the source again, so an office change after the first send never refuses it.
- **Not added.** No outcome code and no envelope field. The web dialog sends no version for a single source; its calendar boundaries already carry one.

## Amendment 2026-12-11: the refusal record

Decided for werk-flow/werkflow-planning#720, under the owner's decision of 2026-12-03 on werk-flow/werkflow-planning#22. The server keeps each refused or conflicted operation until it is settled, so the office can see phone work that did not go through. The device's handling and the answers it gets are unchanged.

- **What is recorded.** After a batch, the operations path records each operation of a named kind and the caller's organization whose verdict was `rejected` or `conflict`: the organization, the operation id, the person the server identified (never the envelope's `actorUserId`), the kind, the outcome and its code, the captured and sent times, the time the server received it, and the job or material line the payload names when the organization holds that row (a correction's job when its proposed facts share one). No payload text. A `retry`, an operation the batch did not attempt after a `retry`, an `organization_mismatch`, an unnamed kind and an operation timed outside the years 0001 to 9999 are not recorded: the device still holds the first two, and the last two belong to no record of this organization.
- **Once per operation.** One record per organization and operation id. A resend, refused again with any code, changes nothing.
- **Settlement.** A later `accepted` or `replayed` send of the same operation by the same person settles the record as the system. The record keeps a fingerprint of the kind, captured time and payload, never the payload; another kind or other content under the same operation id settles nothing. Admin and Büro settle a record as the office, without a note; a second settlement changes nothing. The server cannot know whether the person deleted the operation on the device. A refusal whose batch records after a later, overlapping accepted send of the same operation stays unsettled until the office settles it.
- **Access.** Admin and Büro of the organization read the records. An employee reads none, not even their own; the device shows them their refusals. Only the server writes, through one database function per write.
- **A failure to record** is logged without personal data and changes no answer.
- **Retention.** A daily database job deletes a record 90 days after it was settled. An unsettled record stays until it is settled. A person's records, unsettled ones included, are erased with their account. A person deletes their account only after the office removed their last membership, which it can do only before any time was recorded; recorded time keeps its own guard, and keeping a deleted person's records would be retention the owner's decision does not cover.

## Amendment 2026-12-11: the phone reports a visit's outcome

Decided for werk-flow/werkflow-planning#722. The field worker reports how a visit of an assigned job ended, also without signal. The kind runs the job's lifecycle transitions through the core of the web's lifecycle Server Action (`lib/work-lifecycle/execution-core.ts`), which takes an established caller.

- **Kind.** `job.visit_outcome` carries `{ outcome: 'done', jobId }`, `{ outcome: 'partial', jobId, openPoint }` or `{ outcome: 'not_possible', jobId, reason, note }` (`@werkflow/contracts/visit-outcome`). `openPoint` says what is left, 3 to 1000 characters of text Postgres can hold (no NUL character, no unpaired surrogate), as `note` does. `reason` is `customer_absent`, `no_access`, `customer_declined` or `other`; `other` needs a `note`.
- **Effect.** `done` resumes interrupted or not started execution and completes it. `partial` and `not_possible` interrupt running execution with the open point or the reason as its interrupt reason, and leave execution that has not started as it is. Each accepted report keeps one row in `job_visit_reports`, with the visit of the job on the Berlin day of `capturedAt`, a scheduled one first. A visit the office moved off that day before the upload still counts by its window before the move; after a move that kept no window (the job form's), the visit an earlier upload of that day found counts. A known limit: when the job form moved the visit and no earlier upload of that day exists, the report stands on no visit, because the job form's move event keeps no earlier window; the office then sees that report as its own „Besuch prüfen“ entry for the job, without a visit. Only Admin and Büro sessions read that a report exists; no employee does, not even its reporter. A `capturedAt` ahead of the server's clock is stored as the server's time.
- **Besuch prüfen.** A `partial` or `not_possible` report puts one „Besuch prüfen“ entry per visit into Aufgaben for Admin and Büro, with the report of that visit captured last, so a report sent late never replaces a newer one. The entry goes when the job moves on after the office received the report: execution changes, the job is parked, or a visit of the job is scheduled or moved (a change of only its people moves nothing). Reports of one visit stay one entry, also after the office cancelled the visit. A report on no visit is an entry of its own, so it never hides behind another report of the job. The entry stays open while any report of the visit is open, so a late report that interrupts the work again reopens it, still showing the report captured last. A change the office made before a late report arrived settles nothing, because the office has not seen it yet. A report is history: nothing rewrites or erases it; it leaves only with its job. On a maintenance visit it goes when the office records the visit's outcome on the due work, through E11's existing outcome.
- **Once per operation id.** The database function claims the operation id with the shared write attempt claim after its actor check ([write related rows](../technical/code-quality.md#write-related-rows)). Its request is the payload and `capturedAt`. The same report from the same person answers `replayed` and changes nothing; another report or another person under the id answers `rejected` with `idempotency_conflict`. A refused report releases the claim, so a `done` that the gates blocked may be sent again under the same id once they pass.
- **Refusals.** A job the caller is not assigned to, or a caller who is no longer an active member, answers `rejected` with `forbidden`, also for a resend of a report the server already recorded. A job the organization does not hold answers `rejected` with `not_found`, also for the resend of a report whose job was deleted since. A job closed (cancelled, completed or handed over) before `capturedAt` answers `rejected` with `forbidden`. A job the office closed after `capturedAt` answers `conflict` with `office_changed`. A job counts as closed from its first closing step since it was last open, so a handover after a completion the worker already saw is no change of the office. A `partial` without its open point, or a payload outside the schema, answers `rejected` with `invalid`. Like every named kind, a refused or conflicted report reaches the refusal record with its job.
- **New code `completion_blocked`.** A `done` whose completion gates fail answers `conflict` with `completion_blocked` and the field `gates`: every failing gate of `running_clock`, `open_required_instructions`, `reopened_predecessors`, `missing_evidence`, `open_blockers`, `open_completion_dependencies` and `open_start_dependencies`. Nothing is written. The device keeps the report until the worker resolves the gates or reports another outcome. The native client's German copy for the code and each gate comes with werk-flow/werkflow-planning#730. The web device never sends this kind.
- **Not added.** No read and no envelope field.

## Amendment 2026-12-10: opening job documents online

`GET /api/field-sync/v1/jobs/{jobId}/documents` checks current membership and job assignment for every role. It signs the current files from the same bounded list the v1 work pack shows. The response in `@werkflow/contracts/work-pack` carries each document's id, name, and signed download URL, with the work pack's overflow flag.

Each request signs fresh URLs using the [signed file lifetime](../technical/security.md#revocation-boundaries). The response is private and `no-store`. It omits the ETag so a client cannot receive a `304` and reuse expired URLs. The phone opens documents online and keeps their names in the offline work pack.

## Amendment 2026-12-10: the customer's decision on site

Decided for werk-flow/werkflow-planning#718 (review point A4, agreed with E16 on werk-flow/werkflow-planning#692). It replaces "A review, a customer decision and a signature need the online paths" in the [report drafts amendment](#amendment-2026-11-12-report-drafts): a review still needs the online path, and the customer's decision and signature take this kind.

- **Kind.** `work_artifact.customer_decision` carries `{ artifactId, revisionId, recorderId, decision, reason?, signer, signature? }` (`@werkflow/contracts/customer-decision`): bestätigt, mit Vorbehalt or abgelehnt, the last two with the customer's reason, the signer, and the signature's action id and document. The web's Server Action and the kind call one core with an established caller. The server writes the wording the customer saw and how the decision was taken.
- **The exact revision.** The operation names the revision the customer saw. Revisions are immutable, so the id binds the content: edited content is a new revision and needs a new decision. The revision may be one a `work_artifact.draft` earlier in the same batch wrote. As on the web, it must be the current, customer-facing revision of an Arbeitsnachweis that is not voided, on work the caller may document; it need not be submitted. Unlike the web, the kind names no artifact version: an office step that changes the Arbeitsnachweis but not the revision, such as a review request, never refuses what the customer signed.
- **Conflicts.** A voided Arbeitsnachweis, a later revision of it, and a signature the office deleted answer `conflict` with `office_changed`. A revision that holds a decision answers `conflict` with `version_conflict`. Each leaves the revision without a new decision: nothing is attached to other content.
- **Refusals.** Another organization's Arbeitsnachweis, a revision of another one, an internal revision (another person's draft among them), work the caller is not on, and a signature that is not the caller's upload reserved for this revision answer `rejected` with `forbidden`. A reserved signature that is not registered yet answers `retry` with `upload_missing`: the rest of the batch waits, and the device registers it and sends again. A `recorderId` other than the caller answers `retry` with `unauthenticated`, as the draft's author does.
- **Signature.** The device creates the signature's document id once and asks `POST /api/field-sync/v1/uploads` for a ticket with the Arbeitsnachweis's job and `signature: { artifactId, revisionId }`. The server issues the job photo ticket of the id first: the same key, PUT and `document.register`, so an id another person claimed answers `403` with `forbidden`, as for a photo. Then it reserves the id for that revision, with the decision's checks. A renewed ticket of the same person for the same revision keeps the reservation. An id reserved for another Arbeitsnachweis or revision, or that a document holds, answers `409` with `idempotency_conflict`. The signature registers only on the Arbeitsnachweis's job; another job's registration never commits. The office may link it elsewhere afterwards, as any document. A revision the caller may not decide on gets no ticket: `409` with `office_changed` or `version_conflict`, or `403` with `forbidden`. Another organization's or job's Arbeitsnachweis, and a project's, answers `404` with `not_found`. The web's signature reservation names no revision and stays as it was.
- **Once.** The envelope's operation id is the decision's id. The database function claims it after its actor check with the shared write attempt claim ([code quality](../technical/code-quality.md), "Write related rows"); the claimed request is the payload without the server's wording and capture method. The same request from the same person answers `replayed`, also after the revision moved on or the person lost the job: the decision arrived. Another request or another person under that id, or an id another action holds, answers `rejected` with `idempotency_conflict`. The decision and the signature are one write, all or nothing.
- **Outside this kind.** „Kunde nicht angetroffen“ and „Kunde lehnt ab“ decide no revision. They belong to the visit outcome (werk-flow/werkflow-planning#722).
- **Not added.** No outcome code and no read. The web phone view sends no customer decision; there it stays online.

## Amendment 2026-12-16: the Zeitkonto's months are the caller's own

Replaces the months of "Zeitkonto" in [reading the caller's own time](#amendment-2026-12-04-reading-the-callers-own-time). The read answers the caller's own newest 24 calculated months, and its flag says that the caller has older ones. Months of the organization before the person joined, or after they left, count for neither. The `Zeitkonto` page reads the same.

## Amendment 2026-12-17: the clock's device rules move into packages

Decided for werk-flow/werkflow-planning#778, so the native store ([decision 0013](0013-native-mobile-app.md#offline-sync-the-0010-contract-on-sqlite)) runs the same rules as the web phone view. It replaces where the [contract's amendment](#amendment-2026-12-03-the-contract-moves-into-a-workspace-package) and the [shown clock's amendment](#amendment-2026-11-14-what-the-clock-shows-while-the-connection-changes) say these rules live. No rule, limit, order, payload or message changes.

- **Shared rules.** `@werkflow/domain` owns what the clock shows (`shown-clock-rule`), the order of one person's chain, what stops it and the seven days an unsent event waits (`time-outbox`), the records those rules read and write with their version (`time-outbox-record`), and what a server answer means for the chain (`time-outbox-answer`). `@werkflow/contracts` owns the payload of `time.transition` and the activity selection.
- **Per client.** Each client stores and reads back the records its own way and runs a rule inside one transaction of its store. In the web app those are `time-outbox-store.ts` and `time-outbox.ts` under `lib/field-sync/device/`, with the kept actions, the wipe signal, Web Locks and the send beside them.
- **Still in the web app.** The payload schema of `work_artifact.draft` stays in `lib/work-artifacts/` until the Arbeitsnachweis types and field rules it builds on are in a package.

## Amendment 2026-12-17: the report draft's payload moves into the contracts package

Decided for werk-flow/werkflow-planning#1025, so the native app writes an Arbeitsnachweis by the same rules as the web. It replaces where the [report drafts' amendment](#amendment-2026-11-12-report-drafts) and the [clock rules' amendment](#amendment-2026-12-17-the-clocks-device-rules-move-into-packages) say the payload lives. No limit, required field, code or message changes.

- **Shared.** `@werkflow/contracts` owns the payload of `work_artifact.draft` with its content schema (`work-artifact-draft`), the field rules the editor runs before a save (`work-artifact-field-rules`), and the kinds, content types and photo limit (`work-artifact-types`). The web's online save builds on the same fields.
- **Still in the web app.** `lib/work-artifacts/` keeps the online save's own rules (submit, correction), every other Arbeitsnachweis action and the German labels.
- **Enum values.** The package writes them out and never depends on `@werkflow/database-types`: the phone app imports the package, so every migration would build the app. `lib/work-artifacts/contract-enums.test.ts` fails `typecheck` when a written value and the database differ, in either direction.

## Amendment 2026-12-22: a report draft the server cannot store as sent is refused

Decided for werk-flow/werkflow-planning#1031. It completes the [report drafts' amendment](#amendment-2026-11-12-report-drafts). No outcome code changes: each case answers `rejected` with `invalid`.

- **Unknown fields.** The payload of `work_artifact.draft` is strict at every level, the content and its measurement lines included. A field this server does not know, such as one from a newer app version, is refused and never dropped from an accepted draft. A new field of the draft therefore reaches the server before any client sends it. The web's online save shares the fields but not this rule: it ignores an unknown one, as before.
- **Text.** Every text of the draft, the title included, is text Postgres can hold: no NUL character and no unpaired surrogate. `isStorableText` (`packages/contracts/src/storable-text.ts`) is the one guard, for the visit outcome too. A `retry` here would never end and would hold up the rest of the batch.
- **The device keeps the draft.** It stays whole on the phone, unsealed and marked as refused. It holds up no other draft, no trigger sends it again, and no limit deletes it. The person changes it, sends it again or deletes it. A native client keeps the same rule.

## Amendment 2026-12-23: a report draft that can never be stored gets a final answer

Decided for werk-flow/werkflow-planning#1127. It completes the [amendment on drafts the server cannot store as sent](#amendment-2026-12-22-a-report-draft-the-server-cannot-store-as-sent-is-refused). No outcome code is new.

- **A reference the server does not hold.** A draft names up to three rows besides its job: `siteId`, `instructionItemId` and `responsibleEmployeeRecordId`. One that the office deleted meanwhile answers `rejected` with `not_found` and the added field `reference`, the name of the draft's own field. Another organization's row, another job's instruction and an id that never existed get the same answer, so it never tells the sender that a row exists elsewhere. That is why the server does not accept the draft without the reference: it cannot tell a deleted row from a foreign one, and accepting only the first would.
- **The device takes the reference out.** The draft stays on the phone as refused, with its text and photos, without the named reference and without a replacement. The person sends it again, and it goes through. A name the device does not know leaves the draft whole. A client that does not know the field shows a refusal, as for any other code. A native client keeps the same rule and says which reference is gone.
- **Dates.** A date or time of the draft before year 1 in UTC is `invalid` by the payload's schema. The online save shares the rule: the database refused such a date there too.
- **Anything else the database can never store** is `invalid`: a value out of its type's range (SQLSTATE class 22) or against a check (`23514`), such as a defect described in two letters. A measurement line's id that another line holds is `idempotency_conflict`.
- **Still `retry`.** Every other database failure, an outage and a lock among them. So is a reference deleted between the function's check and its write (`23503`): the resend meets the check and gets `not_found`.

## Amendment 2026-12-23: two precisions on drafts that can never be stored

Decided for werk-flow/werkflow-planning#1127, on the amendment above.

- **The responsible person counts for a defect only.** No other kind stores `responsibleEmployeeRecordId`, so another kind that names a person who is not there is accepted.
- **A revision attached under another operation** is `idempotency_conflict`, as a measurement line's id that another line holds is. It is not among the failures that stay `retry`.

## Amendment 2026-12-23: an app below the minimum version is asked to update

Decided for werk-flow/werkflow-planning#701. It builds the server's side of [0013, "Versions and builds"](0013-native-mobile-app.md#versions-and-builds).

- **New code `update_required`.** A phone app below its platform's minimum gets `426` with `retry` and `update_required` on every v1 address, before the server looks at its identity or its body. Nothing is written, and `retry` keeps the work on the phone. The native client owns the copy.
- **Headers.** The app names itself in `X-WerkFlow-App-Platform` (`android` or `ios`), `X-WerkFlow-App-Version` (three numbers, such as `1.4.0`) and `X-WerkFlow-App-Build`. `@werkflow/contracts/app-headers` holds the names. No rule reads the build number. The over-the-air update id has no header until something reads it.
- **The web is never gated.** It sends none of these headers, and a request without them goes on.
- **What the server cannot read goes on too:** a missing or unknown platform, a missing version, or one that is not three numbers. Refusing it would lock out an app that may be new enough, and an update would not free it.
- **Never authorization.** Whoever leaves the headers out passes, so no access decision depends on them.
- **The minimums** are values in `lib/field-sync/app-version.ts`, one per platform. They start at the app's first version, which refuses none.

## Amendment 2026-12-25: a work pack's material line names its Lager and the job's totals

Decided for werk-flow/werkflow-planning#1261, on [reading a job's field work pack](#amendment-2026-12-04-reading-a-jobs-field-work-pack).

- **Own and job quantities.** Each material line keeps the caller's own takes, uses and returns (`takenQuantity`, `usedQuantity`, `returnedQuantity`). Beside them it carries the job's totals over every person's bookings (`jobTakenQuantity`, `jobUsedQuantity`, `jobReturnedQuantity`). The job totals tell two people on one job what is still open; the own fields tell each person what they hold.
- **Lager.** `preferredLocation` names the Lager to take the line from, as its id and name, or null when the office named none.
- **Source.** The totals and the Lager come from the line the web page shows its assignee, with no further read.
- **Compatibility.** The fields are added; older apps ignore them.

## Amendment 2026-12-24: a time event of a device whose clock is wrong is not recorded

Decided for werk-flow/werkflow-planning#1203. It gives the comparison of `sentAt` with the receipt, named in [the operation envelope](#the-operation-envelope), its effect on `time.transition`.

- **The rule.** When `sentAt` is further from the receipt, before or after it, than the clock tolerance (`c_clock_skew_tolerance` in `transition_time_activity`), the server records nothing and answers `conflict` with `device_clock_wrong`. It is a code of its own, because the reason and the wait below differ from the late event's `correction_required`; a client shows both as „Korrektur nötig“. The server never corrects the device's time by itself: the person may have changed the clock between the tap and the send.
- **What answers first.** Identity, permission and approved vacation on the captured day, then the replay: a resend of a recorded event answers `replayed`, whatever the clock says now. The clock check comes next, before every other check of `capturedAt` (closed period, future, window, order), because those would judge a wrong time. So a fast clock's `capturedAt` after the receipt answers `device_clock_wrong`. `invalid` stays for a right clock, whose device captured the event before its clock was set right. An `invalid` event offers „Erneut senden“, which could record the wrong time once that time has passed.
- **A slow connection is no wrong clock.** A send can wait minutes in a dead spot and arrive with an old `sentAt`. A client therefore measures how long the answer took, on a clock that never jumps. A `device_clock_wrong` that took longer than `CLOCK_ANSWER_WAIT_MS` leaves the event pending, and the next send carries a new `sentAt`. `answerOf` in `@werkflow/domain/time-outbox-answer` owns this and requires the measured wait. A late event's `correction_required` counts however long it took, because it judges no `sentAt`.
- **The chain becomes notes.** While the first event of a chain carries `device_clock_wrong`, every event of it is only a note for the person: the device cannot tell which taps came before the clock was set right, and a silent wrong time is worse than one more entry to file. A tap kept behind the notes is a note too. `chainIsOnlyNotes` in `@werkflow/domain/time-outbox` answers this for every client; the stored format is unchanged. The chain's order is the stored one, never the order of the captured times: after a clock was set back, a later tap has an earlier time. An unreadable record stands in front of the first event the sender halts at for it, and in front of all notes, which send nothing.
- **Nothing is derived from a note.** Its time prefills no form and finds no recorded entry, so [the guided replacement](#amendment-2026-11-14-one-guided-correction-for-a-late-chain-of-a-session-the-server-holds) does not apply. No correction request covers a note, so none leaves the device with a request and nothing behind it is sent. No request covers an unreadable record either, in any chain. The removal after a filed request checks the chain inside its own transaction, because a request can already be on its way when the chain becomes notes. A form that is open with prefilled times then closes, and opens again with the day alone. A late answer to a note changes nothing either.
- **How the person settles notes.** They set the clock to automatic, file the right times for each session, and then delete all notes at once; the question shows them. A note may still be recorded already, when an online call lost its answer, so the first step is to compare with the Zeiterfassung. The form opens with the day alone, and only where the first session began on the device. For a session that still runs, the order of a late chain applies. For one that ended meanwhile, the person corrects it in the Zeiterfassung, because an addition would overlap it. A tap made while the question is open is not deleted. It was tapped behind notes, so it stays as a note, and the person deletes it too.
- **An unreadable record is settled before the notes.** It hides every tap kept behind it, and those are notes too. While one stands in front of the notes, the person sets it aside or deletes it first; the hidden taps then join the notes. The storage keeps this rule itself (`removeShownTimeEvents` in `clock-device.ts`): notes leave only while nothing else of the person waits kept, neither an unreadable record nor a tap whose online call may still answer. A deletion that names notes and a record removes only the record.
- **Not detected.** A device that captured an event under a wrong clock and set it right before the send looks right to the server.
- **Unchanged.** An online call carries no device time. The other kinds do not compare `sentAt`.

## Amendment 2026-12-23: reading who is signed in

Decided for werk-flow/werkflow-planning#698. `GET /api/field-sync/v1/me` answers the caller's id and name, the selected organization and each membership whose access is operational now, with the organization's id, name and role. It carries no email and no other member. The shape lives in `@werkflow/contracts/me`.

- **Why not `today`.** The phone checks its access after a sign-in, at a start and at each return to the app. That check needs the person, not the day, and the choice of an organization needs the list.
- **The header selects, never grants.** An organization the caller is not in falls back to the first membership and is not named. The phone takes a choice only when the answer names the organization it asked for.
- **Growth.** The phone ignores a field and accepts a role it does not know, because an installed app that refused the answer could not confirm its access any more.
- **Freshness.** As for the caller's own time: a source that cannot be read answers `retry` with `unavailable`, the response is private with `no-store`, and unchanged content answers `304` after authorization.
- **Device.** The native app keeps the last answer inside its encrypted session, so the profile names the person without signal. It goes with the session.

## Amendment 2026-12-24: reading the caller's own clock

Decided for werk-flow/werkflow-planning#1204. `GET /api/field-sync/v1/clock` reads the caller's own clock in the chosen organization, through the one read the web's clock uses (`lib/time-tracking/current-clock-state.ts`). Admin and Büro also read only their own clock here. The shape lives in `@werkflow/contracts/own-clock`.

- **Same names.** The fields keep the names and meanings of `LiveClockState` in `@werkflow/domain`, so a native client runs the shared clock rules on them. It derives what the answer does not repeat: `isClockedIn` and `isOnBreak` from `status`, `legacyOpen` from `captureModel`, `breakStartTime` from `statusStartedAt`, and `activeJobId` from the activity.
- **Minutes.** `todayMinutes`, `workMinutes`, `breakMinutes` and the inputs of the break rule count the closed time of `berlinDate`, as computed at `confirmedAt`. The client adds the running activity from `statusStartedAt`, or from the Berlin midnight when it began earlier. On a `canonical` clock an approved correction of the running activity moves `statusStartedAt`; `clockInTime` stays the recorded start of the shift, as on the web.
- **Activity.** `currentActivity` and `currentJob` are the corrected ones after an approved correction of the running activity. `resumeActivity` is what the next step goes on with, without its job when the person may not clock on it.
- **Names.** A job carries its id and title only. Its number, state, customer and project are left out: the day read has them for the caller's visits. The minutes per travel, call-out and internal activity and the ring's timeline are left out too, because the phone's clock shows only worked time and break.
- **Organization.** `X-WerkFlow-Organization` selects as for every v1 read. The answer names its `organizationId`, and a client drops one that is not the organization it asked for.
- **Freshness.** A source that cannot be read fails the request with `retry` and `unavailable`, never as a clock that stands still. The response is private and `no-store`. Its content version is its weak ETag, and unchanged content answers `304` after authorization. `confirmedAt` does not change that version; a new Berlin day does.
- **Device.** The read adds no exception to [device data](#device-data).

## Amendment 2026-12-24: the stored formats and the send order move into the domain package

Decided for werk-flow/werkflow-planning#700, so the native outbox reads the same records and sends in the same order as the web's. It replaces, for these parts, "Each client stores and reads back the records its own way" and "the send beside them" in the [clock rules' amendment](#amendment-2026-12-17-the-clocks-device-rules-move-into-packages), and the file the [stored-record invariant](#amendment-2026-11-12-stored-records-and-the-stops-they-make) names. No field, version, order, envelope or message changes.

- **Shared.** `@werkflow/domain` owns the formats a record is written and read in, the envelope of a time event, and the order a chain is sent in.
- **Per client.** Where the records lie, the transaction a rule runs in, whose session a send uses, and the request itself.

## Amendment 2026-12-25: the office settles refused phone work

Decided for werk-flow/werkflow-planning#721. It gives the office settlement of [the refusal record](#amendment-2026-12-11-the-refusal-record) its screen. What is recorded, who reads it and how long it stays are unchanged.

- **Where.** `Aufgaben` of Admin and Büro, as „Vom Handy nicht übernommen“. The open records come with the office's other pending sets (`read_office_attention_sets`), so the page sends no request for them. The start pages show no entry, because an entry is personnel data.
- **What an entry says.** Only what the record holds: person, kind, reason, captured time, job. The reason speaks to the office (`lib/field-sync/refusal-copy.ts`), not to the person who captured the work. A kind or code of a later release reads as a neutral sentence.
- **Ways on.** An entry links only to a page the reader may use. A Zeitkorrektur is offered for a filed correction, and for a clock event that only a correction can still record (`correction_required`, `outside_recording_window`). No column joins a refusal to a correction. The entry names one only when the person filed exactly one after the refusal whose facts cover the captured minute, whatever its state; none or several lead to the list. A reader who does not decide that person's time goes to the Verlauf.
- **Settlement.** One step without a note, because the owner's decision of 2026-12-03 allows no free text. It says that somebody took care of the work, not that the work was recorded: the office asks the person and adds what is missing through the normal paths. The entry leaves in the first frame and returns with its reason when the write fails.
- **The phone is not told.** The operation stays on the device until the person deletes it or sends it again. A later accepted send of a settled record is recorded as before and changes nothing on the record.

## Amendment 2026-12-25: a refused material booking keeps its job

Decided for werk-flow/werkflow-planning#721. It changes one column of [the refusal record](#amendment-2026-12-11-the-refusal-record), and so the sentence above that what is recorded is unchanged. A use or a return names only its material line. The record now also keeps that line's job in `job_id`, so the office reads the job from the record like for every other kind. Older records stay as they are.

## Amendment 2026-12-26: the clock's start follows the approved corrections

Decided for werk-flow/werkflow-planning#1254. It replaces "`clockInTime` stays the recorded start of the shift, as on the web" in the [own clock's amendment](#amendment-2026-12-24-reading-the-callers-own-clock).

- **Meaning.** On a `canonical` clock, `clockInTime` says since when the time has run without a gap, with the approved corrections, as „Eingestempelt seit“ on the web does. A shift that began before the previous Berlin day keeps its recorded start.
- **Use.** The field is for display. No client counts minutes from it: those come from the counted minutes and `statusStartedAt`, as before.
- **Shape.** No field, version or status changes. A corrected start gives the answer a new content version, as before.

## Amendment 2026-12-25: the clock a phone keeps

Decided for werk-flow/werkflow-planning#700. The native app keeps the server's last clock, so a person can clock in or out at a start without signal. This adds one item to [device data](#device-data) and replaces the "Device" point of [reading the caller's own clock](#amendment-2026-12-24-reading-the-callers-own-clock). The web keeps its own rules.

- **One clock.** Without unsent time the phone keeps one clock: that of the live session's person in their organization. Each read of the outbox deletes every other clock that no unsent time stands on. So a deletion that failed at a sign-out is repeated at the next sign-in, and a change of organization leaves none behind. A clock with unsent time stays for its person.
- **Not deleted at midnight.** Somebody who clocked out yesterday must be able to clock in at seven in a cellar without signal, and a shift over midnight goes on. What ends with the Berlin day are its minutes: on a later day than the clock was confirmed, its closed minutes and its timeline count as zero, and the running activity counts from midnight.
- **A session that ran too long.** 24 hours after its start the server demands the recovery of a running session. From then on the kept clock says so too (`unusually_long`), and no tap goes on from it.
- **Content.** The clock holds no job, customer or project name, only the job's id.
- **Shared.** `keptClockAt` in `@werkflow/domain/kept-clock` owns the day and the 24 hours.

## Amendment 2026-12-26: a correction request names the opened live entry by its time

Decided for werk-flow/werkflow-planning#1134. It adds to [a correction request names the source version it was built on](#amendment-2026-12-10-a-correction-request-names-the-source-version-it-was-built-on).

- **The payload.** The payload's `source` may carry `originalTimestamp`: the recorded time of the live entry that an `edit` opened. A live source has no `factId`, and over midnight it holds several entries of one type. A phone takes the time from the entry's `timestamp` in the own-time read, whose shape does not change.
- **An entry without that time.** When the source holds no entry of the proposed type at `originalTimestamp`, or the request proposes more than one fact, the request answers `conflict` with `version_conflict` and files nothing.
- **Without the field.** A payload without it files as before, with one exception. When the source already has an entry of that type at the proposed time and the server would change another one, the request does not say which it means. It answers `conflict` with `version_conflict`. A phone that lets a person correct an entry at 00:00 therefore sends the field.

## Amendment 2026-12-27: recovery follows the recorded start

Even without signal, the phone asks for recovery at the same moment as the server. Recovery is due only after the open session has run for more than 24 hours. Legacy time and a stopped clock have no session to recover.

An approved correction can move `clockInTime` in either direction. Only then do the web clock, `GET /api/field-sync/v1/clock` and the clock the phone keeps carry the recorded start as `recoveryMeasuredFrom`. When the field is absent, the phone counts from `clockInTime`.

## Amendment 2026-12-26: the own-time read names the employee record and the jobs

Decided for werk-flow/werkflow-planning#1243. It adds two fields to [reading the caller's own time](#amendment-2026-12-04-reading-the-callers-own-time), so the phone can file a Zeitkorrektur and say which job an entry was for.

- **`employeeRecordId`** is the caller's own employee record in the organization, or `null` for a member without one. The server still decides whose time a correction request may name.
- **`jobs`** follows the rule of the employee's Verlauf, through the same function (`readSelectedJobs` in `lib/jobs/option-server.ts`). An open job of the organization is named. For an employee, a finished job is named only when their own recorded time names it, so a job that only an approved correction names stays unnamed. It carries no description, for no role.
- **Freshness.** Both fields count for the content version, so a renamed job is new content. When the jobs cannot be read, the request answers `retry`, never entries with missing names.

## Amendment 2026-12-28: approved corrections on the legacy clock

The web and phone show the same approved corrections on a `legacy` clock. `clockInTime` marks the start of uninterrupted time today. The current activity and `statusStartedAt` tell the phone what to count from then on, just as on a live session.

A correction can supply the missing end. The phone then shows `clocked_out` and adds no minutes. It still uses `captureModel` for the next command because the server requires `continue_legacy` while the recorded clock remains open. A correction alone cannot open a recorded clock.

## Amendment 2026-12-27: a customer decision on the phone

The phone keeps the customer's answer and any signature with the exact revision the customer saw. Accepting the draft alone leaves that evidence on the phone. The visit outcome waits for the decision too.

The recorder can confirm discarding the decision and drawing together before sending the draft or after a definitive rejection for invalid input or a missing reference. Editing starts a new revision that needs a fresh customer review. Until confirmation, even a missing reference stays in the signed content. An unanswered send, acceptance or conflict keeps the revision sealed for reconciliation because the server may already hold it or a newer revision.

The decision follows the [draft's access and retention rules](#amendment-2026-11-12-report-drafts). If the customer gives no statement and declines to sign, the worker can save the report with a note. That creates no customer decision and leaves the visit outcome unchanged.

## Amendment 2026-12-29: the job page brings the report dialog's code

It replaces the way the **Dialog code** rule loads the code; what the field worker gets stays the same. The report dialog's code is now part of a field worker's job page, which their job list prefetches. The first open without signal therefore finds it, and opening a job downloads no code. The page takes the code up once it is idle. An office page still downloads it on the first open, and the next open loads again after a failure and shows one that persists.

## Amendment 2026-12-31: a late operation leaves a newer decision alone

Decided for werk-flow/werkflow-planning#1548. The text above stays as written; where it differs, this section wins.

- **Visit reports.** When the office closed the job, or opened it again, after `capturedAt`, every outcome answers `conflict` with `office_changed`, whatever state the job is in now. A job closed before the report and still closed answers `rejected` with `forbidden`, as before.
- **Clock-ins.** The server records a clock-in, switch or break end captured before the job was interrupted, and the job stays interrupted, so „Besuch prüfen“ stays in Aufgaben. An open blocker does not refuse that time. An interruption by a visit report counts from the report's `capturedAt`, any other from the server's time. A later report on the same interruption counts too. Work that has not started still starts.
- **Known limit.** A phone whose clock is slow within the tolerance can stamp a clock-in before an interruption it followed: the time is recorded, and the job stays interrupted until the next clock-in.
- **Blocked job.** This corrects [the rule of 2026-11-09](#amendment-2026-11-09-an-offline-time-event-is-never-recorded-after-its-receipt). An open blocker or start dependency refuses only a clock-in that would start or resume the job. Work in progress accepts it, so a blocker never stops a worker from ending a break.
- **Unchanged.** An „Erledigt“ from before a colleague's „Teilweise erledigt“ still completes the job, because the two in their real order end the same way.

## Amendment 2026-12-31: a blocker and the end of a break

Decided for werk-flow/werkflow-planning#1548. It limits the last sentence of the **Blocked job** point above to a job that is still in progress: there a worker can end a break despite an open blocker. When the job was interrupted during the break, a break end from after the interruption would resume it, so an open blocker or start dependency refuses it.

## Amendment 2026-12-31: a booking, a correction and a photo refuse text the database cannot hold

Decided for werk-flow/werkflow-planning#1551. It extends the "Text" rule of [the report draft's amendment](#amendment-2026-12-22-a-report-draft-the-server-cannot-store-as-sent-is-refused) to the note of a `material.booking`, the `reason` of a `time.correction_request` and the `fileName` of a `document.register`. Each answers `rejected` with `invalid`, and the operations behind it go on. No outcome code is new.

- **Kept operations.** The phone reads a stored booking or photo by its own looser format, never by the payload's contract. One that an earlier app version kept with such a text stays readable, is sent and comes back refused. Its person books anew or takes the photo again.
- **File names.** The person does not type a photo's name, so the phone never asks about it: a name the database cannot hold becomes the name of a photo without one.

## Amendment 2027-01-01: notes beside a record the phone cannot read

Decided by the E16 lead for werk-flow/werkflow-planning#1556. It applies [the rule for notes](#amendment-2026-12-24-a-time-event-of-a-device-whose-clock-is-wrong-is-not-recorded) to the phone, whose unreadable records lie in the chain itself. The web is unchanged.

- **A deleted first record.** Its own verdict is unknown, because a newer version may have reinterpreted that field (invariant 8). So the first event that stays becomes a note, and nothing behind it is sent. Only a stop that waits in the secure store with another reason proves that the record was no time of a wrong clock; then the chain goes on.
- **A record that stays.** The phone cannot mark it as a note. So a deletion that would take notes, or an unreadable first record that may be one, and leave an unreadable record fails whole. Deleting everything at once works.
- **Why a note, not a refusal.** The clock's „Löschen“ names the whole chain, so only a tap made while its question is open stays. As a note it still shows its time, and the person files the right one and deletes it.

## Amendment 2027-01-01: a stop the browser cannot save in the time outbox

Decided for werk-flow/werkflow-planning#1555. This extends [the rule for a device whose clock is wrong](#amendment-2026-12-24-a-time-event-of-a-device-whose-clock-is-wrong-is-not-recorded) to cover a failed write.

If IndexedDB refuses a stop, the browser keeps the operation, person and organization ids, outcome and code in localStorage, never a time. Every outbox reader applies the stop to its event. The next successful change to that chain stores the verdict with the event or applies the person's retry or deletion. Only then does the browser remove the stop from localStorage. A later answer never replaces a stored `device_clock_wrong`. If localStorage also refuses the write, the open page holds the stop. Closing the page before the outbox saves it loses the stop.

## Amendment 2027-01-01: a clock-in from before the job was parked

Decided for werk-flow/werkflow-planning#1630. The server records a clock-in, switch or break end for work, travel or a call-out if the worker captured it before the current parking began. The job stays parked and its execution state stays the same, even if work had never started. The server still refuses an operation without a captured time, a time captured at or after parking and any clock-in on a finished job.
