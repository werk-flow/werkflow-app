# Rendered sweeps, batch 42, reader a

Read at `ff602ea4d0`. Loop sizes: counted by importing the registries. Seconds: `lib/testing/selection/group-durations.json`. No browser ran, so every saving is arithmetic; **[A]** marks an assumption.

**Who selects what.** `audit:visual` and both `audit:visual:drift` groups run on nearly every product change (`lib/testing/selection/group-selection.ts:40`). `audit:layout:<area>` and `audit:layout:skeletons:<area>` run when a page, tab or dialog of that area changes (`lib/testing/selection/surface-closure.ts:86`). `audit:visual:acceptance:*`, `audit:layout`, `audit:layout:viewports` and `audit:layout:standalone` render no registered files, so a screen PR does not select them. They run in full runs and when their own test code changes.

## 1. Sweep × assertion

L/D = light and dark. "Ready" = `expectReady`: URL, h1, live reads, nothing busy, no failed region, clock and report button, fonts.

| Sweep (seconds) | Screens and roles | Widths, themes | Assertions |
| --- | --- | --- | --- |
| `skeletons-*` (2,101) | 241 measured cases: pages and tabs; admin, buero (110), employee (16). `/zeiterfassung/**` excluded | 1280, 375; L/D, **a full journey per theme** | Held skeleton shows; part boxes, loading against ready, ≤ 8 px; every painted frame; tab keeps its header; a page has a skeleton; Ready. Pictures compared with nothing |
| `surfaces-*` (2,619) | 83 default views, 59 tabs, 263 dialogs; admin, employee | Default: 1280, 375 L/D. Tab: 375, 768, 1024, 1280, 1680, axe at 375/1280 L/D. Dialog: **1280 twice**, 768, 375, axe at 1280/375 L/D | Default: axe and page structure, employee 44 px. Tab: also overflow, cards, scrollers, marker discs, active tab in view. Dialog: opening focus, Tab cycle, Escape and focus return, fit, footer reach, native controls, axe, employee 44 px |
| `mobile-viewport` (191) | 49 admin and 9 employee list pages | 375, light | Overflow, no table or native control, no document scroll, current area item in view, idle main thread, nothing under the clock dock, nothing moves after usable, area header, request controls |
| `viewport-details` (231) | 72 admin pages wide; 23 admin details, scoped handover, 2 employee work packs and 2 aliases at 375; clock dock | 768, 1024, 1280, 1680; 375; dock 375 and 1280; light | Wide: overflow measures only. Phone: as above. Dock while clocked in. Calendar never swaps back to its skeleton |
| `standalone-screens` (63) | 20 screens, own sessions | 1280, 375; L/D | No failed region, overflow, axe |
| Acceptance rounds without `company`, `sets` (2,921) | Round `ui-round`: 142 pages and tabs, 263 dialogs, 20 standalone = 1,710 images. Round `d2`: 45 cases, 94 images | 1280, 375, 1024 on four details; L/D | Ready (standalone: settled, no failure, fonts); filled primaries ≤ 1 (L/D); press feedback, 16 px inputs, employee 44 px, touch paths (**last theme, dark, only**). Pictures compared with nothing |
| `acceptance-company` (785) | 126 captures: 104 converted screens, 12 unconverted, 10 second records; four roles | 1280, 375 (1920 for some); L/D; 2x | Own data shows, no other region empty, Ready, drift (held if converted), `check`. Pictures compared with nothing |
| `drift-admin`, `drift-team` (670) | The same 104 converted screens, same company, same roles | Layout widths: 1920, 1280, 375 or 1280, 375; L/D | Own data, Ready, drift (sizes, type, colour, glyph, one primary, layout, fonts, root), `check` |
| `references` (420) | 74 app families, 20 standalone, 14 shell states | 1440, 375; L/D | Page pixels and text; shell pixels and text on every app view; shell fit; current entry; fonts |

## 2. Cuts, largest saving first

### C1. Skeleton journeys in one theme: about 980 s

- **Goes:** `dark` in `tests/audit/support/skeleton-geometry-cases.ts:20`. All roles, routes, tabs and both widths stay.
- **Still proves it:** the light journey through the same loop (`tests/audit/support/skeleton-geometry.ts:159`).
- **Why dark adds nothing:** the recorder reads boxes only (`lib/testing/skeleton-geometry/recorder.ts:36`), "independent of text, color" (`geometry.ts:1`). The app's only `dark:` utilities swap the standalone logo (`components/shared/standalone-screen.tsx:37`), which this sweep never opens. The dark block (`app/globals.css:874`) sets only colour and shadow tokens. All 486 baseline keys are exact light/dark pairs.
- **Fault:** the loading row of `/auftraege` is 20 px taller than the loaded row at 375 px. Light fails: the edge moves more than 8 px (`geometry.ts:14`).
- **Arithmetic:** 241 cases × 0.5 s fixed **[A]** = 120 s. (2,101 − 120) / 2 ≈ 990, rounded down. Six of 36 groups have no recorded time, so the real figure is higher.
- **Risk:** very low. A future dark-only size rule would escape.
- **Build: small.** That line, `lib/testing/spec-support/skeleton-geometry-cases.test.ts:29`, and removal of 243 dark baseline keys, which the shrink-only list allows.
- **Selected often:** yes. An Angebote or Rechnungen change runs 297 s of commercial skeletons; about 140 s go.

### C2. Company captures the drift groups already check: about 610 s

- **Goes:** in the group run only, the 104 converted screens' own captures in `tests/audit/visual/acceptance-company.spec.ts:30`. The 12 unconverted screens and all 10 second records stay (44 of 257 width visits). `--grep "@ACCEPT shk-betrieb …"` and `compare:screen` keep all 126.
- **Still proves it:** `tests/audit/support/drift/converted-screens.ts:29-30`. Both specs use `inEachCompanyView`, so they share the seed, role, `expectData` (`company/screens.ts:960`), Ready (`company/views.ts:90`), `expectNoDrift` and `check`. I compared widths for all 104: drift runs every company width, and adds 1920 for 67 of them.
- **Fault:** `/kunden` shows its empty state, or a button gets a second filled primary. `drift-admin` "admin-kunden has no drift" fails at the same width and theme.
- **Named covers:** `ki-navigation#17` and `ki-start#11` rest on `expectKiHistory` here; drift runs it as `check`. `final-17.tsv` names this spec as the press cover of `field-record#2`. That is wrong today: this spec presses nothing (`lastScheme` is `false`, `:66`). The real cover is the worker's job page in `acceptance-pages.spec.ts`, 375 px, dark, which every cut here keeps.
- **Arithmetic:** (785 − 45 s seeding **[A]**) × 213/257 ≈ 613.
- **Risk:** low. Drift measures at 1x, company at 2x. Full runs lose 2x pictures that nothing compares; `compare:screen` reads only its own run's.
- **Build: small to medium.** Filter by `WERKFLOW_TEST_LANE` when the tests register; `lib/testing/runner/visual-reference-updates.ts:13` already reads it. Discovery in `verify` must see the same lane, or its test list will not match.
- **Selected often:** no, full runs only.

### C3. Light half of the acceptance rounds: about 400 s

- **Goes:** in the group run, `light` in `inventoryCaptures` (`tests/audit/support/acceptance-rounds.ts:94`) and in the standalone list of the same round. Focused runs keep both themes for before and after pairs.
- **Still proves it:** the dark visit of the same case. It already carries every press (`acceptance-captures.ts:269`) and counts primaries again (`:229`).
- **Why light adds nothing:** only the primary count and a picture are measured there. The count compares fills with `--primary*` of the active theme (`lib/testing/primary-actions.ts:11`), so it follows the token. `--control` is `var(--primary)` in both themes. All 56 baseline entries are equal light/dark pairs. Contrast in both themes belongs to axe (`surface-audit.ts:57`).
- **Fault:** a second filled button in the payment dialog. Dark counts 2 against a limit of 1.
- **Keep dark, not light:** a deleted contract rests on the dark press. The registry press runs in both themes (`tests/ui-contracts/presentation.spec.ts:31`).
- **Arithmetic:** 855 light images × about 0.47 s **[A]** ≈ 400. A drift view costs about 0.55 s without its opening. Range 250 to 450.
- **Risk:** low. **Build:** small once C2's lane filter exists.
- **Selected often:** no, full runs only.

### C4. Measure a dialog at 1280 px in the opening that proves its keyboard path: about 390 s

- **Goes:** one of two openings at 1280 px in `auditDialog`. `surface-audit.ts:166` opens the dialog on a page loaded at 1280 and closes it; `:185-186` reloads the page and opens it at 1280 again to measure. Merge them: opening focus, `measureLayer`, Tab cycle, Escape, focus return. Then only 768 and 375 open anew.
- **Keep both openings** for the four dialogs with own tabs and for `work.loading`. That leaves 258.
- **Still proves it:** the same functions on the same role, width and themes. No assertion goes. The measure restores its scroll.
- **Fault:** a footer button below the fold of the payment dialog at 1280 px. `expectDialogFits` fails in the merged opening.
- **Arithmetic:** (2,619 − 83 default views × 3 s − 59 tabs × 5 s **[A]**) / 274 dialogs and dialog tabs ≈ 7.6 s each, for four openings, four axe passes and the Tab cycle. At 1.5 s per page load and opening **[A]**: 258 × 1.5 ≈ 390. Range 260 to 490.
- **Risk:** low. 768 and 375 still open it fresh, each after a page load. `commercial.payment`, `commercial.reverse-payment` and the contact and site dialogs keep every check.
- **Build: small to medium,** one function. Run all 21 groups once.
- **Selected often:** yes. Commercial has 39 dialogs: about 58 of 232 s.

### C5. Pictures in the skeleton sweep: about 190 s after C1

- **Goes:** `writeCapture` at `skeleton-geometry.ts:171` in the group run. It receives no scope and no primary identity (`:180`), so it only takes a picture.
- **Still proves it:** the box comparison. A failed test still leaves a trace, a screenshot and `skeleton-geometry.json`.
- **Fault:** the one in C1.
- **Arithmetic:** 241 × 2 widths × 2 phases × 0.2 s **[A]** ≈ 190.
- **Risk:** medium. The picture also holds the loading state about 0.2 s longer, which may let a late fallback paint. Replace it with `nextFrames` and compare two runs with the existing geometry comparison (`lib/testing/skeleton-geometry/comparison.ts`).
- **Build:** small. **Selected often:** yes.

### C6. Only colour rules in axe's dark pass: about 170 s, the least certain

- **Goes:** in `axeBothThemes` (`surface-audit.ts:57`), the dark pass runs `color-contrast` and `link-in-text-block` only. The other rules do not depend on the theme.
- **Still proves it:** the light pass runs all rules (`axe.ts:62`).
- **Fault:** an icon button without a name fails in light; grey text too faint in dark fails `color-contrast` in dark.
- **Arithmetic:** 83 + 59 + 263 + 11 = 416 views × 2 widths = 832 dark passes × 0.2 s **[A]**. Time one group first.
- **Risk:** low. Leave `standalone-audit.ts` alone: its logo image differs by theme.
- **Build:** small. **Selected often:** yes.

### C7. Round `d2-2026-10-22`: about 145 s

- **Goes:** `fieldTargetCaptures` (`acceptance-rounds.ts:157`) and its entry at `:171`.
- **Still proves it:** round `ui-round-2026-10-17` in the same spec files. Comparing role, route, view, state, width and theme, **94 of 94 d2 images are already in it**. The employee's 44 px check is the same call.
- **Fault:** a 36 px button on the worker's `/aufgaben` at 375 px. `employee-aufgaben` in the kept round reports `target44`.
- **Arithmetic, seconds per width visit:** pages 19 × 2.34, time 22 × 3.64, customers 3 × 3.43, work 2 × 4.92, settings 1 × 2.41 = 147.
- **Risk:** none for checks. "A round stays while its record or owner review is open" (`:170`): confirm that the October review is closed.
- **Build:** small, the simplest of all. **Selected often:** no.

### C8. The first tab is the default view: about 100 s

- **Goes:** `auditDefaultView` for the 16 pages whose first listed tab is their default (`surface-audit.ts:223`), and those 16 tab captures in the `pages` round (`acceptance-rounds.ts:100`).
- **Still proves it:** `auditPageTab` runs the same axe passes and 44 px check at 1280 and 375, plus overflow (`surface-audit.ts:90-123`). The page capture already presses the same controls.
- **Build in a guard:** assert that the first tab is active **before** the click.
- **Fault:** an unnamed button on `/kunden`. Tab `aktiv` fails axe.
- **Arithmetic:** 16 × 3 s **[A]** = 48, and 32 width visits × 2.34 × 0.75 after C3 = 56.
- **Risk:** low. **Build:** small. **Selected often:** the 48 s, yes.

### C9. Dark shell picture around every page family: about 45 s on nearly every product PR

- **Goes:** `expectShellReference` in dark at `tests/audit/visual/references.spec.ts:107`. Shell fit and the current entry stay in both themes, and so does the page picture.
- **Still proves it:** the light shell comparison on every family and both devices, and 14 shell cases in both themes (`:135-157`).
- **Fault:** a page that pushes a rail entry 10 px down fails in light. A wrong dark rail colour fails in the shell case.
- **Arithmetic:** 74 × 2 × 0.3 s **[A]** ≈ 44.
- **Risk:** low. **Build:** small.

### C10. Small repeats in `viewport-details`: about 25 s

- **Goes:** `expectPhoneLayout` after the two alias redirects (`:103`), because `mobile-viewport.spec.ts:27` opens both destinations; the redirect assertion stays. Also the wide case of the 13 admin routes with tabs, whose first tab gets the same measure at the same four widths (`surface-audit.ts:90-123`).
- **Keep** the project page, which has no tabs, and the other pages.
- **Fault:** a 900 px table on `/kunden` at 768 px. Tab `aktiv` fails.
- **Arithmetic:** 2 × 2.5 + 13 × 1.5 **[A]**. **Risk:** low. **Build:** small. **Selected often:** no.

## 3. Looked like a repeat, but is not

- **Drift in dark.** Its layout rules repeat, its colour rule does not: a fixed white equals a token in light and fails only in dark.
- **Drift at 1920 px.** Only there do some layouts show the preview beside the list.
- **Drift and references on the same page.** One holds rules on company data, the other pixels and words on the golden world.
- **`surfaces` default view and `mobile-viewport` at 375.** The default view measures no overflow at all. Clock dock, idle main thread and late movement exist only in the viewport specs.
- **`viewport-details` wide for pages without tabs.** The only overflow check at 768 to 1680 px.
- **Buero in the skeleton sweep** (110 cases, about 450 s after C1). Its baseline equals the admin's on every shared route, so most cases do repeat today. But a loading page that ignores the role moves when the office lacks a section, and four areas are named covers. Doubt keeps it.
- **First tab in the skeleton sweep.** It measures a switch back to the tab, not a page load (`geometry-tab.ts`).
- **1024 px on four detail pages.** Their columns switch there, and the count has its own accepted entries.
- **Presses on real pages and the registry press contract.** Only the page shows a control covered by something else.
- **Acceptance rounds and `surfaces` on the same dialogs.** One visit could run both: 263 × 2 openings × 2 s **[A]** plus 142 pages × 2 s ≈ 1,300 s less per full run. I advise against it. It is a large build and moves about 1,000 s of presses into groups that screen PRs select.

## Do first

| Cut | Seconds | Groups a screen PR selects |
| --- | --- | --- |
| C1 | 980 | yes |
| C2 | 610 | no |
| C3 | 400 | no |
| C4 | 390 | yes |
| C7 | 145 | no |
| **Total** | **2,525** of about 10,900 | 1,370 |

C7 goes before C5 and C6 because it cannot lose a check. Time one group before C4. C9 is small, but nearly every product PR gains it.

No cut touches a role refusal, a money amount or a named cover's role and width.
