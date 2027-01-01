# Component registry

Each row names the component that owns an interaction. Components live in `components/ui/<name>` and hooks in `hooks/` unless the row names another home.

First ask of every choice: entities or a fixed enum? A raw `Select` holds a fixed enum with fewer than ten options. An entity list (people, customers, jobs, sites, catalogs) assumes 30 or more entries and is searchable. `Select` throws above nine options in development.

| Need | Component |
| --- | --- |
| List page, record page or section | [Page patterns](#page-patterns) |
| Other page frame | `PageShell`, `PageHeader`, `PageBody` (`components/shared/`) |
| Route tabs of an area | `AreaNav` in the area's `layout.tsx` (`components/shared/`) |
| Header action whose dialog lives in suspended content | `PageActionProvider`, `PageActionButton`, `usePageAction` (`components/shared/page-action`) |
| Header actions that suspended content renders | `PageHeaderSlotProvider`, `PageHeaderSlot`, `PageHeaderActions` (`components/shared/page-action`) |
| Subpage title, detail card title | `SubpageHeader`, `SectionTitle` (`components/shared/`) |
| Key figure, running time, time in a calendar entry | `figureClass('entry' \| 'row' \| 'key' \| 'tile' \| 'running')` (`components/ui/figure.ts`), on the element that holds the number; `tile` follows the screen width |
| Screen outside the app shell | `StandaloneScreen` with `StandaloneTitle` (`components/shared/`) |
| Page of WerkFlow support's area | `SupportFrame` in the area's layout (`components/support/`), then the page frame |
| Columns of a detail page and its skeleton | `DetailColumns` (`components/shared/`) |
| Form field | `Field`; on an invalid submit, `focusFirstInvalidField` (`lib/ui/field-validation`) |
| Action or submit | `Button`: `default` for the one primary, `outline` for an action repeated per row, `selected` for the chosen of several or a toggle that is on, `destructive` only for an irreversible step |
| An icon or a choice that can wrap | `Button`: `size="icon"` for a labelled icon, `size="choice"` for text, both at least 44 px high on phones, 36 px on desktop; `shape="round-on-phone"` for the action inside a round field |
| Clickable region with its own shape | `PlainButton` |
| Search field | `SearchInput`, named with `aria-label` |
| Link inside running text | `TextLink`; standalone: `Button variant="link"`, `flushStart` below text |
| State | `StatusPill` (`domain`, `state`; the map picks the color) |
| Exception on an item | `Marker` (`name`, or a free one its `family`); a job's priority `jobPriorityMark` |
| What an item is | `KindIcon` (`kind`) |
| Someone works on it now | `LiveDot` |
| Short label that is no state: a type, a role, a link, a name | `Badge` (`secondary`, `outline`, `muted`, `plain`, `accent`, `tint`; no variant carries a state's color) |
| Count on a button or link | `CountBadge` (`tone`, `size`) |
| Dialog | `DialogContent size` (`sm` to `4xl`, `window`), `DialogBody`, root `pending`; `placement="anchored"` for a sheet above the clock dock; `workspace` for tabbed create forms |
| Dialog only some roles open (create, edit) | `lazyDialog` (`components/shared/lazy-dialog`): its module downloads on the opener's intent (`PageActionButton` through `usePageActionLoader`, `RowActionsMenu onOpen`) or on first open |
| Confirmation whose action runs a request | `ConfirmActionDialog` (`components/shared/confirm-action-dialog`): stays open while the request runs and on failure, shows the failure in its footer, closes on success |
| Destructive confirmation | `AlertDialog`, root `pending`; `AlertDialogBody` scrolls a long confirmation between header and footer; without it the footer sticks to the bottom; a failed confirm shows in `AlertDialogFooter error` |
| Sheet, menu, popover | `Sheet`, `DropdownMenu`, `ContextMenu`, `Popover`. Use `SheetContent size="panel"` for a right panel that fills the phone without a side border. A `DropdownMenu` item that opens a dialog needs no focus handling: the menu leaves focus in the dialog, which returns it to the trigger on close |
| Row menu that survives an optimistic replace or a Realtime remount | `RowActionsMenu` |
| Table | `Table`, `SortableTableHead`, `TableRow interactive` (`"select"`: click selects, double click opens); an interactive row's menu or toggle sits in `TableActionsCell`; a number column passes `numeric` to `TableHead` and `TableCell` (tabular figures, a dash when empty; lint refuses `text-right`) |
| Card row on phones, row in a divided card | `ListRow` (`variant="plain"` inside `divide-y`, `variant="panel"` without a border); its menu or checkbox sits in `ListRowActions` |
| Table of input fields | `FieldTable` with `FieldRow` (`components/shared/field-table`): cards on phones, two `short` cells share a line; controls can join their row's `form` |
| List skeleton | `SkeletonTable`, `SkeletonRows`, `SkeletonList` fed by the list's columns; `hiddenHeader` for a column without a title |
| Page skeleton | `Skeleton` in `components/loading-states/` |
| Row the user just created | `PendingRow` |
| Pending at one row | `InlinePending` with `useBusyIds` |
| Optimistic list edit | `useOptimisticList` |
| Progress | `useBatchProgress` over many items; `Progress` with a German `label` |
| Manual refresh, section retry | `RefreshButton`, `useRouterRefresh` |
| Settle a list fed by server props | `useSettleOnChange`, passed as `useServerAction`'s `settle` |
| Read a client component starts | `useClientRead`; its `failure` renders through `SectionError failure` or a select's `loadFailure` |
| Entity choice | `SearchableSelect`, `SearchableMultiSelect` fed by `useJobEntityOptions` |
| Switching the place the person works in, such as the organization | `SwitcherSelect`: one control, the action that adds a further place ends its list |
| Entity choice with create | `SelectWithCreate`, `ClientSelectWithCreate`, `LocationSelectWithCreate` |
| Employees, jobs | `EmployeeMultiSelect`, `JobMultiSelect` (`components/auftraege/shared/`) |
| Fixed enum under ten options | `Select` |
| Date, month, time, date with time | `DatePicker`, `MonthPicker`, `TimeInput`, `DateTimeField` |
| Hours, quantity, other number | `DurationHoursInput`, `QuantityStepper`, `Input inputMode="decimal"` with `lib/ui/decimal` |
| Phone, IBAN, PLZ, euro amount | `Input kind` (`PHONE_KIND`, `IBAN_KIND`, `POSTAL_CODE_KIND` from `lib/ui/forgiving-input.ts`, `AMOUNT_KIND` from `lib/ui/amount-input.ts`): the keyboard, the normalized value and its problem in `Field` when left; lint refuses `type="tel"` |
| Yes or no, checklist step, long text, password, one-time code | `Checkbox`, `ChecklistRow`, `Textarea`, `PasswordInput`, `InputOTP`; a `maxLength` of 20 or more shows the characters left in `Field` |
| Photo tiles, full screen | `PhotoGrid`, `PhotoViewer`; inside another viewer `ZoomableImage` (pinch, double tap, swipe down closes) |
| File choice | `FileInput` in `Field` names the choice („Bild auswählen“) and shows the file name. A custom button hides its file input with `hidden` or `sr-only`. Use `useFileDrop` with `drop` (replaces the desktop button) or `FileDropTarget` alongside |
| Hide parts of an image before it leaves the device | `ScreenshotRedactor` (`components/problem-reports/`): drawn boxes burn into the pixels (`burnRedactions`) |
| Optional form block („Weitere Angaben“) | `FormDisclosure` |
| Clock actions | `ClockActionList` over `deriveClockActions`, `TimeActivityDialog`, `JobPickerModal` |
| Document linking | `DocumentLinkDialog`, `AttachDocumentDialog` (`components/dokumente/`) |
| Inline-editable detail fields | `MetadataSection` (`components/shared/`) |
| Feedback | `Banner` through `useBanner()`, `UrlFlashBanner` after a redirect, `ErrorText` inline |
| Failed region | `SectionError` with `title`, or `failure`; its sign is `FailureIcon`; `held` keeps a failure as content, like a failed chat answer; a server-loaded region `RegionLoadError` (`components/shared/`); a whole page `app/(app)/error.tsx` |
| Empty list or region | `EmptyState` with `reason` and one of `action`, `nextStep`, `onReset`, `done`; `size="compact"` inside a card section |
| Week grid | `CalendarGrid` (`components/shared/calendar-grid`) |
| Sideways scroll | `ScrollRegion` (`calendar`, `tab-strip`, `area-nav`, `table`) |
| In-page tabs | [PageTabs](#page-patterns) |
| Edit of recorded time in a closed month | `useClosedTimePeriods` with `isEntryInClosedPeriod` |
| Separate object, person image | `Card`, `Avatar` |

Building blocks, not for direct use: `Label`, `Calendar`, `RegisterOpenDialog`, and the internals behind `SearchableSelect`.

## What the components already do

Use them instead of re-implementing: focus return to opener or neighbour (re-rendered, moved or duplicated controls carry `data-focus-key`), or to the retry while a `StaleRegion` holds the opener, search with a clear button, de-DE filtering (`filterByQuery` in `lib/ui/search`), empty states, a retry for a failed option read, `allowNone`, an `action` slot for inline create, `readOnly`, dialog-aware portals, listbox keyboard semantics.

## Extend the registry

- Compose from these components. `DocumentLinkDialog` is the model.
- A new interaction pattern is allowed. Design it deliberately and add its row here in the same change.
- Native controls stay out of the web app on phones too. The registry controls are touch-friendly (44 px targets, `inputMode`).

## Page patterns

Use the pattern for the page and its loading view. Pass the same labels, columns and available actions to both. The parts set `data-pattern` on their roots and `data-pattern-region` on the regions you use.

- `PageHeader` aligns the title and the scrolling `PageBody` on desktop. Both sit in one `PageShell`. Give the header its subtitle and route navigation. It owns inset, divider and spacing. Phone header actions can wrap.
- `ListPage` and `ListPageContent` in `components/shared/list-page` draw `list-page`. Pass `back` for a parent list, `eyebrow` for the area and `primary={null}` when no action applies. Group `results` by title. Use `usePageAction` for dialogs, `kind: 'link'` for creation pages, `kind: 'menu'` with `DropdownMenu` around the trigger for choices, `kind: 'loading'` with its label while loading.
- Put counts in `summary`, `null` while loading. `ListPageRows` holds phone links and placeholders. Show `pagination` for multiple pages, `pagePastTheEnd` beyond them.
- Desktop shows `primary` in `header`, then `figures`, `tabs` beside `tools`, `filters`, `results` and `pagination`. Wide screens can add `detail`. Phones put `tools` before `tabs`, `primary` last. Pass `tabs={{ label, links }}` for addresses, `search.onSubmit` for Enter, `refresh` without search.
- `RecordPage` draws `record-page` with `back`, `number` and ready, loading, empty or failed `state`. Use `Section` descriptors or a `region` with its own retry. Load with `RecordPageFrame`.
  - Desktop puts `facts` left of `main`, which starts with `next` and ends with history. At 1920 px `side` moves right. At 1280 px use `afterMain` or `afterFacts`.
  - Phones keep back, number and menu together. Edit moves into the menu. Reserve two lines for an unknown title. Long titles expand. Status, customer, address and outlined `quick` links precede `next`, main, side, facts and history.
  - Standard records and skeletons with `compareFacts: { mode, original, pane: ComparisonFacts }` keep `facts` beside the document. On phones, `main` checks precede facts, original, side and history. Mode `form` puts the original before facts. Import `ComparisonFacts` only on the page doing the comparison. The embedded `FormLayout` owns the filled action. Pass `cancel` to discard edits and return to existing values. Omit it on first entry. Otherwise use `next.action` with outlined alternatives.
  - Wrap list and record in `RecordNavigation`. Pass destination, title and a form's `'form'` through `useRecordNavigation` for a same-company loading hint. The record supplies the final title.
- `FormLayout` in `components/shared/form-layout` draws one `form` root. A page passes `header` with its title, optional desktop `description` and either its `back` link or the area's `nav`. Embedded forms omit it. In a dialog pass `dialog={{ onCancel }}` to scroll the fields between its header and buttons.
  - `RecordFormFrame` holds a draft: path, title, state, `actions`, outlined `tools`, one form whose `record` has `back` and outlined `steps`, and `stale`. `components/shared/kept-record` supplies `stale` and holds open dialogs.
  - The regions are optional `header`, `fields`, optional `feedback`, then `actions` for editable forms and their placeholders. Each of `sections` has title and fields. `Field` holds a control, `FormPair` two fields sharing a desktop row.
  - Pass `onSubmit` and `submit` with the label and pending flag, or two to three outlined `choices`, which Enter never sends. The only filled action is submit. `cancel={false}` omits a desktop page's ghost cancel. A failed save keeps the ready form and its draft. `error` shows a failure, `feedback` a notice. A loading read takes the same sections with placeholders and the same submit label. An empty or failed read keeps the way back and offers the next step or retry.
  - A page that keeps the last read passes `stale: { stale, onRetry }`. A failed refresh makes the form inert, except back. For one line without controls, pass `{ kind: 'notice', message }`, and `loading: true` while it loads.
- `FormGroupsLayout` groups independent forms. Its `stale` holds groups sharing a read. Each entry in `groups` has its `id`, `title`, `state` and `stale`. `read` shows facts, or values without edit rights. `primary` names the only group with a filled submit.
- `DialogLayout` in `components/shared/dialog-layout` owns the `dialog` root and its one title. Pass `open`, `onOpenChange`, `title`, `description` and `state`. The left-aligned `header` precedes `body`. Only the body scrolls. A ready read can supply one filled `action` and request a ghost cancel. A view with several decisions passes `footer` with its `buttons` and `pending` instead. Optional `actions` stay at the bottom of the layer, with 44 px controls on phones. A form passes `{ kind: 'form', form }` with the form state. The embedded form supplies the only actions and takes no header. Loading, empty and failed reads use the same frame.
- `BulkBar` in `components/shared/bulk-bar` belongs inside list `results`. Its `bulk-bar` root is a named toolbar with `count`, `actions`, then `clear`. Supply the selection label, count, actions and `onClear`. Each action has a label, icon and handler. Use `variant="destructive"` for removal and keep its confirmation. The bar floats above the bottom of the page without moving rows. On phones the selection replaces the bottom create action at the same inset. Clearing it restores that action and returns focus there from the bar. Desktop keeps the header action visible. Below 28 rem of available bar width the number sits above the count label and the first icon sits above its action label. The remaining actions go into the menu. This breakpoint depends only on the space for the bar, so changing the count cannot switch layouts. Extra actions live in the overflow menu. Loading keeps the footprint, an empty selection removes the bar and a failure offers retry.
- `PageTabs` draws `page-tabs`. Label the underlined `strip`. Pass named `items` with literal values for the tab inventory, `short` for phone labels, `count` for totals (`counts` when live). Filters change lists. Views take a `panel`. Use `loading` for placeholders.
- `DialogTabs` locks every tab while `pending`. Keep drafts above `DialogTabPanel` so switching tabs preserves them.
- Without tabs, desktop `filters` stand beside the search. `opensNarrowed` counts a filter on the phone's button without a chip. `ListPage` takes `icon` `plus` or `upload`, the area's `AreaNav` as `nav`.
- Use `AreaNav` for routes. It shares the underlined row with `PageTabs` and keeps links with `aria-current="page"`. In-page tabs keep arrow-key navigation. Both rows scroll sideways on narrow screens.
- Use `TabsList viewSwitch` with `TabStripSkeleton viewSwitch` in a toolbar or directly beneath `AreaNav`. The compact switch keeps the underline and omits the second divider. When a heading, search or other content separates the rows, keep the full content strip. Use `TabCount` for counts on a `TabsTrigger`.
- `Section` in `components/shared/section` draws `section`: its `content` under an optional `heading` with `count`, one quiet or outlined `action` or several `actions`, and `note`. Keep the heading while loading. Density is regular on the page, compact in previews and fact in a facts column. Lists, sections and tab panels take a `RegionState`: content, a matching skeleton, an empty reason and next step, or a failure message. A client read supplies its retry. A server read retries the route.
- Use `ChatPage` in `components/shared/chat-page` for a conversation with history. Pass `start` for a new chat. List the threads with `ChatHistoryList`, one `ChatHistoryGroup` per stretch of time (`groupChats` in `lib/ui/chat-history.ts`), and each thread as a `ChatHistoryLink` in a `ChatHistoryItem`, with its time, last line and „Wartet auf dich“. The phone shows recent chats below the introduction. On desktop they stay on the left. In a sheet pass its header as `panelHeader` and `width="narrow"` to `ChatConversation` for the `chat-panel` layout without history. Pass the line that the assistant can be wrong as `disclaimer`. Pass `search` for the button beside the desktop column's heading, such as `ChatSearchButton`; the phone uses the header search.
- Use `ChatStart` for the introduction: the greeting and one lead sentence that names what to ask. Only an actionable suggestion gets a panel fill here: `ChatStarters` puts questions from the person's own work in its children, each with the figure it asks about. Use `ChatMessage` for each message, its `state` for a running, stopped or failed answer, and `ChatPrompt` for a task or question. A change the assistant proposes is a `ChatProposal` (`components/shared/chat-proposal`) with one `ChatProposalChange` per change, the notes to check before confirming, a button worded as what confirming does, and „Ändern“, which returns to the composer. Pass `ChatComposer` the draft and `answerPending`.
