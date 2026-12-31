# Drift guard

The drift guard (`lib/testing/drift/`, `tests/audit/support/drift/`) holds every company screen to the Grundlagen sheet and the page part picked for it (werk-flow/werkflow-planning#848, "No drift"). It measures each screen at 375 and 1280 px, and at 1920 px where its layout names that width, light and dark, in main or, for a layer, in the topmost open dialog. `audit:visual`, which every change that can move a screen selects, holds each converted screen to every rule. `audit:visual:acceptance:company` measures all screens and keeps their findings.

## Compare one screen with its design

While you build or fix a screen, run one command with its id from the screen table:

```sh
bun run compare:screen admin-kunden
```

It captures only that screen's own company views, on Boat when it can: every role and dialog, each at the widths of the layout, or 1920, 1280 and 375 px without one, light and dark. It measures the design pages in `werkflow-planning` the same way and prints one table of differences. `--designs <folder>` reads other design pages. `--run <run key>` compares the run of an earlier `compare:screen` for this screen again, without a capture. It passes nothing when the tree changed since, or when that run's capture command failed, was stopped or recorded no end.

- **Difference**: a drift finding, another page part, a part size the design never uses, or a missing part when the design page draws this very screen and no layout names its parts. Equal differences share one row. Fix it.
- **Missing**: a view without a passed picture in the run's acceptance index, an absent design page or state, a view without one part on both sides, a failed test or capture command, a capture of another tree. A missing view never passes.
- **Judge by eye**: a part or size only one side draws. The data or the approved layout can explain it.
- **Not measured**: the report names it. Use the contact sheet, which shows design and screen side by side.

The command exits 0 only when it compared every view and found no difference and nothing missing. It uses no model and replaces no gate: its run (`bun run test:audit:focused --compare <screen>`) takes exactly that screen's company captures and no other option, records their drift for the table and is no attempt of the repeat rule. Every other run fails on drift, whatever it selects, and so does the reference spec in every run. The table, the contact sheet and the pictures of the design stay in the git-ignored `.agent-logs/screen-comparison/`, which no CI artifact takes. The design is private, so never put them in a PR.

A capture of another state than the page with its data (loading, empty, failed) names the design's state as `designState` in `tests/audit/support/company/screens.ts`. Without it, the command compares it with the finished page.

## Rules

- **The screen table** (`lib/testing/drift/screen-table.ts`) gives each screen its page part and the mockup of the signed-off design it is held to: its own, or its pattern's. The lead approves every change to it. `lib/testing/spec-support/drift-screens.test.ts` fails on a screen without a row.
- **Grundlagen** (`lib/testing/drift/grundlagen.ts`, Tier 2): a registry part in a size the registry gives it, text on the type scale, only theme tokens painted (text at full strength), only icons Grundlagen shows, a status colour only in a pill, marker, calendar entry, message or button, no disc of its own, one filled action. The allowed sizes and icons come from the registry, the Button's from its variant table in every size and shape, and the Grundlagen page (`tests/audit/support/drift/registry-render.tsx`), the steps and colours from the page's own tokens. `tests/ui-contracts/drift-measures.spec.ts` plants one fault per rule and proves each fails.
- **One file per converted page**: the PR that converts a page adds `lib/testing/drift/converted/<first screen>.json` with the page's `screens`, `files` and `layout`, and edits no shared list, so PRs that convert different screens merge without a conflict. `lib/testing/drift/converted.ts` reads the folder. The pages converted before it keep their entries in `converted-files.json` and the layout modules beside it.
- **The picked layout** (`lib/testing/drift/layouts.ts`, Tier 2): each converted screen has a layout per width, which the lead approves. A layout lists its regions in rows top to bottom and side by side, regions nested in a region, a list's preview beside several consecutive rows, regions docked at the root's bottom, and the parts nested where it names them: a floating one, or one shown only while rows are selected. `lib/testing/drift/layout-measure.ts` compares the rendered screen: exactly the named regions show, each in its place, rows in order in whole pixels, all the regions of one row on one line, a preview beside rows right of them, from the first one's top at least into the last, each nested part once (a section or page tabs around it count for nothing), docked regions at the root's bottom, and a root with docked regions ends where main's content ends, above the room the app frame keeps for the clock dock. A region shows when an ancestor that hides its overflow without scrolling leaves something of it; content below the fold or in a scroll container that itself shows scrolls into view and shows. Two regions compare in the scroll context they share, so a list that spills out of its region fails, while the same list in a scroll body passes, two regions in one scroll body keep their order below its fold, and a region scrolled out of view stands where its scroll body shows. A floating part covers none of its region's content with its scroll bodies scrolled to their ends, and stays within the region and the viewport. `lib/testing/spec-support/drift-layouts.test.ts` holds each layout to its pattern's order rules (on the phone, a chat page's recent chats stand only in the conversation, between its header and its docked composer), refuses a nested form with a header and a dialog that shows actions beside its form's, and wants a capture with rows selected for each part shown only then. `tests/ui-contracts/drift-layouts.spec.ts` plants each fault and proves it fails.
- **Pattern parts only** (`ui/pattern-parts-only` in `eslint-rules/ui-rules.mjs`, Tier 2): the files a converted screen draws, listed in its page file, import no page frame, Tabs or Card, directly or through a component that is no pattern part, render no heading of their own, and set no layout, spacing or size by class or style. A class the rule cannot read, such as an imported recipe or spread props, counts as a breach. The list only grows: a file leaves only when it is deleted, or renamed and listed under its new name, and a screen only with its page, when `unconverted-screens.json` no longer names it either. The view of one role or state that is gone while its page stays needs its reason in `lib/testing/drift/removed-views.json`, `"<screen>": "<why>"`, in the same PR. The reason goes when the view returns, so each removal needs a newly submitted explanation in the same diff, and a reviewer judges whether it is true (Tier 3) (`heldBack` in `lib/testing/publication/shrink-only-lists.ts`). `eslint-rules/pattern-parts-ratchet.json` holds the breaches still to repair and only shrinks. `lib/testing/spec-support/drift-screens.test.ts` wants each converted screen listed with its page, and `lib/conventions/pattern-parts-lint.test.mjs` plants each fault and follows each listed file's imports.
- **No page left behind** (Tier 2): a screen renders its page part as its root, or is unconverted: it stands on `lib/testing/drift/unconverted-screens.json` and no page file names it. No screen joins that list, and a converted screen stays converted while it exists. To remove one, take it off the company screens, the screen table, this list and its page file in one PR, and list the files it leaves behind under another screen. So the unconverted screens only get fewer, and every rule holds from the conversion on. The company run keeps each screen's findings, held or not, under `.agent-logs/playwright-runs/<run>/drift/`: the work list of the screens still to convert.
- **The first converted screen** puts `tests/audit/visual/references.spec.ts` on the files that hold the KI organization (`lib/testing/selection/test-groups.ts`), because the company lives there. `lib/testing/selection/test-groups.test.ts` fails until it does.

A finding on a converted screen is a drift to repair, never a reason to change a rule. A part Grundlagen lacks goes into the registry in its own PR first.

## Compared before converted

When a PR converts screens, compare every element of each design on one commit of the PR. Include all roles, states, widths and themes that apply. A renamed entry on the unconverted list counts as a conversion. Put the total in the PR body on its own line. Every comparison line must pass.

```text
Mockup comparison: 12 elements, 0 open, at abc1234
```

Fix every blocker before merging. Broken behavior, clipping, overlap, hard-to-read text, and regressions in keyboard use, touch, data, permissions or speed block the change. For minor visual differences that leave the screen usable, keep pictures on the private UI list (werk-flow/werkflow-planning#1492). Give the count and distinct list references in the same line, for example `Mockup comparison: 12 elements, 0 open, 2 polish (V7, V19), at abc1234`. Keep private details out of the PR.

### Recheck after a fix

Keep the full comparison line. To refresh individual elements, number the comparison rows from 1 across all converted screens. Group consecutive rows that use the same files and commit. For example, after a loading state fix at `def5678`, only rows 5 through 8 have a new commit.

```text
Mockup rows: admin-example 1-4 from app/example/page.tsx at abc1234
Mockup rows: admin-example 5-8 from app/example/loading.tsx, components/example/skeleton.tsx at def5678
Mockup rows: admin-example 9-12 from components/example/preview.tsx at abc1234
```

Use one full line with these rows. Cover every number once and every file in each screen's converted page record. A single row takes its number alone. Use the full comparison commit or a later PR commit. Name all files that draw those elements. Reviewers check the assignments and the visual judgment.

`Check` (`lib/testing/ci/design-comparison.ts`, Tier 2) follows imports and shared layouts. A screen can fetch data without importing the handler. Changes to a route handler or its runtime dependencies therefore require a recheck of all rows. `Check` names stale rows and the input that changed. An edit confined to another page keeps the comparison. Unknown inputs require a fresh comparison. A merge of `main` keeps the evidence. A conflict resolution counts as a PR edit. After a rebase, compare again on a commit of the rebased PR.

After editing the body, rerun the failed `Check` job. A body edit starts no run. The queue relies on the green PR check because its squash no longer contains the named commits.
