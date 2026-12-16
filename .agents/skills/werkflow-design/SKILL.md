---
name: werkflow-design
description: WerkFlow's design language and UI conventions. Use for any UI work: components, Tailwind, layouts, forms, dialogs, feedback, loading states, color, dark mode, accessibility.
---

# WerkFlow design

- **Tokens** in `app/globals.css` carry color, type, radius, elevation, focus and motion. Change the look there.
- **Behavior** lives in the components of `components/ui/` and `components/shared/`. Change it in its component, never at the call sites.
- **Rules** live here. Lint (`eslint.config.mjs`, `eslint-rules/ui-rules.mjs`) and the tests under `lib/ui/` and `lib/conventions/` enforce most of them; their messages name the fix.
- **Composition is free** inside the tokens: layout, hierarchy, density, type steps, color use. The [design rubric](../../../docs/technical/standards-audit.md#rendered-design-acceptance) scores it against the reference set.

When code and a rule disagree, fix the wrong side. Change a rule only by a deliberate design decision.

| File | Read when |
| --- | --- |
| [registry.md](registry.md) | You need a control, field, row, dialog or feedback component. |
| [traps.md](traps.md) | You touch hydration, dialogs, banners, `app/globals.css` or a freshness test. |
| [calendar.md](calendar.md) | You change `components/kalender` or `lib/calendar`. |

## How to work

Before you place a control or choose a flow, name the role, its task and the next step.

### Add a page

1. Build the frame from `PageShell`, `PageHeader` with the German title and `PageBody`, the data behind `Suspense`. In an area with subpages, the area's `layout.tsx` owns `PageHeader` and `AreaNav`; the subpage renders `SubpageHeader`.
2. Render the skeleton from the page's own frame and column definitions in the route's `loading.tsx`. A new top-level route gets an entry in `components/sidebar/org-switch-overlay.tsx`.
3. Return `RegionLoadError` when a server read fails. A client section uses `SectionError`. Its `title` names what is missing; its sentence says what still works, by default „Alles andere kannst du weiter nutzen.“
4. Register the route in `lib/testing/selection/mobile-route-inventory.ts` and `surface-groups.ts`, its in-page tabs in `page-tab-inventory.ts`, its page family in `tests/audit/support/visual-families.ts`. A screen outside the app shell goes to `standalone-route-inventory.ts` and uses `StandaloneScreen` and `StandaloneTitle`.
5. Run `bun run lint <files>` and `bun run test:unit lib/conventions/route-loading.test.ts lib/ui/skeleton-pairing.test.ts lib/ui/detail-columns.test.ts lib/testing/selection/`.

### Add a form or a dialog

1. Use `DialogContent size`, a real `<form onSubmit>` and a `type="submit"` primary button. Wrap every control from the [registry](registry.md) in `Field`.
2. On submit, pass the field errors to `Field` and call `focusFirstInvalidField`. The submit stays enabled, and so does an action button that needs a choice or typed text; each is disabled only while its request is pending.
3. Bind pending state through `useServerAction` or `usePendingTask`, and pass `pending` to the dialog root. Keep the values in `useFormDraft`; its `saved` keeps edits typed while the save runs. A submit that leaves the page ends its task with `untilPageLeaves()`.
4. On failure, keep the dialog open with its values and show the `describeFailure` sentence in `ErrorText`. On success, close it and confirm with `Banner`.
5. Add the dialog to `lib/testing/selection/dialog-inventory.ts` and its opener to `tests/audit/support/dialog-openers/<area>.ts`.
6. Run `bun run lint <files>`, `bun run test:unit lib/ui/dialog-contracts.test.ts lib/ui/field-contracts.test.tsx lib/testing/selection/dialog-inventory.test.ts lib/conventions/german-copy.test.ts`, then `bun run test:verify --group audit:layout:<area>`.

A dialog opens with focus on its first control; one that starts later to protect data names it with `startControlId`, which the layout audit checks. Enter submits through the native form, with no `onKeyDown` shim; a draft save is an explicit `type="button"`.

### Add a list or a table

1. The data side follows [realtime and caching](../../../docs/technical/realtime-and-caching.md). Define the columns once; the table header and the skeleton both read them.
2. Render `SortableTableHead` and `TableRow interactive` on the desktop, and the same rows as `ListRow` cards below the tablet breakpoint, with every column's information.
3. Render `EmptyState` with a `reason` and exactly one next step; its type refuses anything else. `action` is a control the role may use, an `outline` button, `nextStep` a sentence for a role that cannot act here, `onReset` the filter reset of a search without a match (title „Keine … gefunden“), and `done` a list that is empty because the work is done, such as Aufgaben. An empty source reads „Noch keine …“. It starts at the left edge without an icon; in a container without padding, pass the padding.
4. Page with `ListPagination` and `parseListPage`.
5. Run `bun run test:unit lib/ui/row-contracts.test.ts lib/ui/skeleton-pairing.test.ts lib/ui/empty-state-copy.test.ts lib/ui/list-pagination-render.test.tsx`. Look at the list at 375 px.

### Change an accepted design

1. Render the current screen and the proposal before you build ([rendered design acceptance](../../../docs/technical/standards-audit.md#rendered-design-acceptance)). A new direction with real alternatives goes to the owner in the plan ([Decide or ask](../../../AGENTS.md#decide-or-ask)).
2. Fix a shared problem in the token or the primitive, a local one at the call site.
3. After the lead accepts the result, update the visual references and run `bun run test:verify --group audit:visual`.

## Defaults a reviewer judges

Tier 3. Diverge when one clearly does not fit, and record why.

- **Placement for the person doing the work.** Cut clicks, navigation and dead ends. A control stays on screen in proportion to how often its role uses it. A shortcut goes only where a task needs it, never onto every page. On the phone the primary action sits at the bottom, in thumb reach.
- **Figures lead somewhere.** A start-page figure says what it means and opens the next step („3 Aufträge ohne Termin“ leads to planning). No sentence under a heading unless it helps the task.
- **Forms forgive.** Validate a field when it is left. Accept loose input and normalize it: phone, IBAN, PLZ, amounts with comma or dot (`Input kind`). Prefill what WerkFlow knows. A limited field shows the characters left (`maxLength` in `Field`).
- **Tables.** Numbers right-aligned in tabular figures, never truncated, and a dash for a missing value, distinct from zero and from loading (`numeric` columns). Text truncates with the full value reachable. The header stays pinned, and the first column where the table scrolls sideways. A sort arrow only on the sorted column. No button on every row: reveal it on hover or focus, with an overflow menu on touch. No density toggle.
- **Long operations** with known steps (import, migration, PDF or export, upload) show progress or the steps ([wait ladder](../../../docs/technical/realtime-and-caching.md#feedback-and-stability)). A slow action passes `waitLine`, saying what runs.
- **Phone feel.** The press state shows on touch-down. Phone input text is at least 16 px, so iOS does not zoom. What hover reveals has a touch path. A photo or document opens full screen with pinch and double-tap zoom and closes with a swipe down (`PhotoViewer`).
- **Motion** grows from its trigger, can be interrupted and staggers what arrives together. The more often an action runs, the less it animates.

## Color

- Color carries one meaning everywhere; the map lives with the tokens. Orange is the primary action (`primary`) and a ticked mark (`control`), dark content on it. Blue (`primary-text`) is a link, the current place, today and the keyboard focus. `bg-foreground text-background` is a chosen day, month or time segment.
- `accent` is what is selected: a fill, frameless. `hover` is never `accent`, `panel` (a quiet region) never `muted` (a small fill), and a neutral label takes `neutral-soft`. A hovering row never fills with `panel`: in dark they match.
- A state family has a tone for words, `-soft` for a fill, `-line` for its hairline, `-mid` for a dot or a bar. A chart series takes `chart-*`, never a state's color.
- A colorless screen fails the rubric's Color & contrast, and so does decorative color.
- One filled primary action per view and per open dialog. The clock dock is exempt.
- Every token pair passes WCAG 2.2 AA and the APCA floors in light and dark (`lib/ui/contrast-contracts.test.ts`, no exceptions). A new color is a token for both themes with its pairs in that test. Tokens flip for dark mode, so add no `dark:` class.
- A state renders as `StatusPill`; the one status map (`components/auftraege/status-classes.ts`) gives it one of seven families: one color, one glyph, one meaning. A kind, number or version stays quiet, without a glyph. No other file colors a state.
- A `Marker` names an exception on an item that keeps its own state: urgency, a missed deadline, a missing part, a contradiction. It is no pill, so nobody reads it as the state. Its name decides sign and color; a free one names its family.
- Red means harm if nobody acts soon: Notfall, Konflikt, Überfällig. Importance alone is never red, or red stops warning; so Hoch has no color.
- A list row carries a marker only when it changes what the reader does next: a mark on every row singles out none.
- `KindIcon` says what an item is, in gray. `LiveDot` says someone works on it.
- Text takes a token color at full opacity; opacity modifiers are for fills and borders.

## Shape, type and focus

- Corners: `rounded-xs` a ticked box or a key cap, `rounded-sm` a pill or a calendar entry, `rounded-md` a control, `rounded-lg` a card, a menu or a dialog. Only what floats casts a shadow: `shadow-float` a message or a button, `shadow-pop` a menu, a panel or a dialog.
- Size steps carry hierarchy; the smallest size for a sentence is `text-xs`, and `text-2xs` is only for counters, initials and key caps. The tokens adapt to phones, so add no phone variant for size.
- A page never names a font. Text is the default, a heading element or `CardTitle` takes the heading font, and a key figure, a running time or a calendar time takes `figureClass(step)` (`components/ui/figure.ts`). Numbers in a table or a sentence stay in the text font with `tabular-nums`.
- The fonts live in `fonts/`, built by `fonts/build.py`. Both hold every character the interface draws (`lib/conventions/font-characters.test.ts`); add a new one in the script.
- Every font is `optional` and preloaded, so a late font never moves the page (`lib/conventions/root-font-wiring.test.ts`). A font that misses the first paint leaves its stand-in until the next load: keep it as wide and high as its font (`tests/ui-contracts/foundation.spec.ts`).
- An image of the app calls `showAppFonts` first (`tests/audit/support/app-fonts.ts`); `document.fonts` can report a stand-in as loaded.
- Headings come from `PageHeader` (`h1`), `SubpageHeader` (`h2`) and `SectionTitle`.
- Icons: Lucide only. `app/globals.css` sets the stroke, so pass no `strokeWidth`. An icon-only button is `Button size="icon"` with a German `label`: its name and desktop tooltip.
- Focus indicators live in the registry: fields use `focus-field`, controls `focus-control`, large surfaces `focus-surface` or `PlainButton focusAppearance="surface"`. A focused field turns its own frame blue, also after a click; other outlines show only on `:focus-visible`.

## Density and layout

- The shell's `<main>` is the one main landmark. `PageBody` owns padding and scrolling and reserves the scrollbar's width.
- No page scrolls sideways at any width; only a `ScrollRegion` does. Columns follow the content width: tracks are `minmax(0, …)`, a toolbar wraps. Full height is `h-dvh`, never `h-screen` or `vh`.
- The sidebar shows every link and the profile card at 1280 × 800 for every role, and every link sits in a group (`tests/ui-contracts/sidebar.spec.ts`, `lib/ui/sidebar-nav-groups.test.ts`).
- The bottom edge belongs to the clock dock. A new floating layer is registered in the fixed-position lint, and the layout audit proves it leaves the dock free.
- Inside `data-field-worker`, the registry grows buttons, tabs and row links to 44 × 44 px on phones.
- No box inside a box. A card frames a separate object; space, type and dividers separate sections.

## Dialogs and confirmations

- A long dialog scrolls its `DialogBody`, a long confirmation its `AlertDialogBody`, between a fixed header and footer.
- A destructive confirmation is `AlertDialog` with only `AlertDialogCancel` and `AlertDialogAction` and no form; Cancel takes the first focus. The title names object and verb („Auftrag „X“ löschen?“), the body the consequence in one sentence, the action its outcome („Endgültig löschen“). Destructive styling marks only an irreversible step.
- Success closes the dialog and a `Banner` confirms; no inline flash, no timer. The root's `pending` blocks every close until the answer lands; a form inside reports with `useReportPending`. Escape returns focus to the opener.
- A confirmation that runs a request is `ConfirmActionDialog`. It closes at once (`closesAtOnce`) only when the surface under it shows the pending state and the failure. A create dialog closes optimistically only when no correctable server error can follow.

## Loading states

- A page and its skeleton render from one frame and share the list's columns and `interactive` flag; in an area, the subpage skeleton renders content only. Granular loading: [realtime and caching](../../../docs/technical/realtime-and-caching.md#feedback-and-stability).
- A skeleton never replaces data that exists. After the user's action the rows stay, and a `PendingRow` or an inline indicator shows the change.
- A placeholder is `Skeleton`, a running action `Spinner` or `Button pending`, other running work `animate-live`.
- Content that draws after the first HTML holds its place: a browser-only `dynamic` names its `loading`, and a section's own read shows its skeleton, never nothing.

## Feedback

`Banner` (through `useBanner()`) carries global feedback, `ErrorText` inline errors. There are no toasts. Sonner is banned.

| Intent | Surface |
| --- | --- |
| Save, create or edit succeeds | Success banner |
| Save, create or edit fails | `ErrorText` at the point of action, dialog stays open |
| Delete succeeds | Redirect with `UrlFlashBanner`, or a success banner with „Rückgängig“ |
| Reversible move (park, drag, status change) | Success banner with „Rückgängig“, after persistence |
| Micro-toggle | Quiet on success; on failure, revert with the message |
| Long-running operation | Progress banner, then success or error |
| Background or page-level failure | Error banner |

| Interaction | First-frame feedback |
| --- | --- |
| Create from a dialog | Optimistic row in place (`useOptimisticList`) or `PendingRow` |
| Toggle, reorder or status move | Optimistic change, revert with the message |
| Row action | `InlinePending` through `useBusyIds` |
| Section edit | `InlinePending` from `useServerAction`'s `isPending` |
| Edit from a dialog | Button spinner, then the row shows `isSettling` |
| Operation over many items | `useBatchProgress` as `role="progressbar"` |
| Manual refresh | `RefreshButton`, the rows stay |

Bind pending state to the awaited call (`useServerAction`, `usePendingTask`, `useBusyIds`), never a router transition. Optimistic content carries the `unconfirmed` marker (`lib/ui/unconfirmed.ts`) until an authoritative read confirms it.

## No silent failures

- A failed write shows at the point of action. `console.error` alone, an empty `.catch` and `void mutation()` hide it. Reset a pending flag in `finally`.
- A failed read shows its retry (`SectionError failure`, a select's `loadFailure`), never an empty list or a bare string.
- Error copy says what happened, why if known, and what to do next, in German, without backend internals. One failure gets one surface.
- Offer an action only after its pre-check: the role predicate in `lib/ui/role-prechecks.ts`, the object or state rule in `lib/ui/action-prechecks.ts`.

## Copy

- Natural German with "du", real umlauts and `ß`, sentence case, the ellipsis `…`, quotes „…“.
- A button names its outcome („Auftrag anlegen“); a lifecycle button names its step.
- A date reads `01.09.2026`. An id, code or ticket code never reaches the screen; a label map falls back to neutral German such as „Änderung dokumentiert“.

## Never

- Hardcode a hex, `rgb()` or `hsl()` value, an arbitrary radius or font size, or a numbered palette class.
- Write a raw `<button>`, text `<input>`, `<h1>` or `role="alert"`, a native date, time, number or select control, `<datalist>` or `<details>`.
- Put `max-w-*` on `DialogContent`, or import a Radix primitive outside `components/ui/`.
- Switch off an axe rule in a spec, or assert a palette class instead of a semantic token.
- Keep a rejected design as a test baseline, or update a visual reference to pass a failing run.

## Verify your work

1. Run `bun run lint`, `bun run test:unit` and `bun run test:ui`.
2. Run `bun run test:verify`, then the sweeps the plan leaves to the nightly run: `--group audit:layout` when a shared control or token changed, `--group audit:layout:<area>` for each changed area, and `--group audit:visual` after an accepted redesign.
3. Capture each changed screen before and after with an `@ACCEPT` set ([captures](../../../docs/technical/standards-audit.md#captures)): both themes, 375 px and desktop, empty, `-loading` and `-error`. Walk the keyboard path yourself.
4. `bun run test:ui tests/ui-contracts/foundation.spec.ts` writes the Grundlagen page, every real component and token, to `.agent-logs/ui-contracts/<run>/grundlagen/`. A new registry component goes on it (`lib/ui/foundation-page.test.ts`).
5. Score a new screen or a redesign with the [design rubric](../../../docs/technical/standards-audit.md#rendered-design-acceptance).
