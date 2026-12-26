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
| An icon or a choice that can wrap | `Button` with `size="icon"` for a labelled icon or `size="choice"` for text. Both are at least 44 px high on phones and 36 px on desktop. Use `shape="round-on-phone"` for the action inside a round field. |
| Clickable region with its own shape | `PlainButton` |
| Search field | `SearchInput`, named with `aria-label` |
| Link inside running text | `TextLink`; a standalone link is `Button variant="link"` |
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
| Card row on phones, row in a divided card | `ListRow` (`variant="plain"` inside `divide-y`, `variant="panel"` for a surface without a border); its menu or checkbox sits in `ListRowActions` |
| Table of input fields | `FieldTable` with one `FieldRow` per entry (`components/shared/field-table`): a card on phones, where each control stands in `Field density="form"` and two neighbouring `short` cells share a line. A row that saves on its own passes its `form`, which its controls join through the `form` attribute. On an invalid submit, `focusFirstVisibleInvalid` |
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
| Yes or no, long text, password, one-time code | `Checkbox`, `Textarea`, `PasswordInput`, `InputOTP`; a `maxLength` of 20 or more shows the characters left in `Field` |
| Photo tiles, full screen | `PhotoGrid`, `PhotoViewer`; inside another viewer `ZoomableImage` (pinch, double tap, swipe down closes) |
| File choice in a form | `FileInput` inside `Field`, its button naming what to choose („Bild auswählen“); it shows the chosen file in German. A picker behind its own button stays a raw `<input type="file">` with `className="hidden"` or `"sr-only"`; lint refuses a visible one |
| Hide parts of an image before it leaves the device | `ScreenshotRedactor` (`components/problem-reports/`): drawn boxes burn into the pixels (`burnRedactions`) |
| Optional form block („Weitere Angaben“) | `FormDisclosure` |
| Clock actions | `ClockActionList` over `deriveClockActions`, `TimeActivityDialog`, `JobPickerModal` |
| Document linking | `DocumentLinkDialog`, `AttachDocumentDialog` (`components/dokumente/`) |
| Inline-editable detail fields | `MetadataSection` (`components/shared/`) |
| Feedback | `Banner` through `useBanner()`, `UrlFlashBanner` after a redirect, `ErrorText` inline |
| Failed region | `SectionError` with `title`, or `failure`; its sign is `FailureIcon`; `held` keeps a failure as content, like a failed chat answer; a server-loaded region `RegionLoadError` (`components/shared/`); a whole page `app/(app)/error.tsx` |
| Empty list or region | `EmptyState` with `reason` and one of `action`, `nextStep`, `onReset`, `done`; `size="compact"` inside a card section |
| Sideways scroll | `ScrollRegion` (`calendar`, `tab-strip`, `area-nav`, `table`) |
| In-page tabs | [PageTabs](#page-patterns) |
| Edit of recorded time in a closed month | `useClosedTimePeriods` with `isEntryInClosedPeriod` |
| Separate object, person image | `Card`, `Avatar` |

Building blocks, not for direct use: `Label`, `Calendar`, `RegisterOpenDialog`, and the internals behind `SearchableSelect`.

## What the components already do

Use them instead of re-implementing: focus return to the opener (a control that renders anew carries a stable `data-focus-key`), search with a clear button, de-DE filtering (`filterByQuery` in `lib/ui/search`), empty states, a retry for a failed option read, `allowNone`, an `action` slot for inline create, `readOnly`, dialog-aware portals, listbox keyboard semantics.

## Extend the registry

- Compose from these components. `DocumentLinkDialog` is the model.
- A new interaction pattern is allowed. Design it deliberately and add its row here in the same change.
- Native controls stay out of the web app on phones too. The registry controls are touch-friendly (44 px targets, `inputMode`).

## Page patterns

Use the pattern for the page and its loading view. Pass the same labels, columns and available actions to both. The parts set `data-pattern` on their roots and `data-pattern-region` on the regions you use. Keep the marks and the layout inside the parts.

- `PageHeader` aligns the title and the scrolling `PageBody` on desktop. Keep them siblings in the same `PageShell`. Give the header its subtitle and route navigation directly. Leave the inset, divider and spacing to the header. On the phone, header actions can wrap. `ListPage` owns its separate bottom action.
- `ListPage` and `ListPageContent` in `components/shared/list-page` draw `list-page`. Give the frame a German title and at most one `primary`. Its create dialog uses `usePageAction`. While the route loads, pass `kind: 'loading'` with the same button label. Put the count in the `summary` under the title. Pass `null` while it loads. Use `ListPageRows` for the phone links and their placeholders. Show `pagination` only for multiple pages or to return from a stale page. Desktop puts `primary` in `header`, then shows `figures`, `tabs` beside the search and refresh `tools`, `filters`, `results` and `pagination`. A wide screen can show `detail` alongside. On phones `tools` precede `tabs` and `primary` follows the body.
- `RecordPage` in `components/shared/record-page` draws `record-page`. Supply `back`, the record `number` and a ready, loading, empty or failed `state`. The `header` holds the path, title, status, customer and address. Only the `next` card can have a filled button. Its alternatives are outlined inside the card. Use `Section` descriptors for the columns and history. Each read can fail and retry independently.
  - At 1280 px, `facts` sit on the left. The `main` column starts with `next` and ends with history. At 1920 px, `side` becomes a third column. Give its sections `afterMain` or `afterFacts` to place them at narrower desktop widths.
  - At 375 px the back arrow, number and menu stay on the top line. The edit action moves into the menu. Reserve two lines for an unknown title. A short title takes one line and a long one expands in place. The status, customer and address precede the optional outlined `quick` links. Then come `next` with its full-width action, the main sections, folded side sections, facts and finally history.
  - Wrap the list and record in `RecordNavigation` to show a known title while loading. Pass the destination and title through `useRecordNavigation` on navigation. Only the matching company and route can use the hint. The record read always supplies the final title.
- `FormLayout` in `components/shared/form-layout` draws one `form` root. A page passes `header` with its title, optional desktop `description` and either its `back` link or the area's `nav`. An embedded form omits it. Inside a dialog pass `dialog={{ onCancel }}` to scroll the fields between its header and buttons.
  - The regions are optional `header`, `fields`, optional `feedback`, then `actions` for editable forms and their placeholders. Give each entry in `sections` a title and its fields. `Field` holds each control, `FormPair` two fields that share a desktop row.
  - Pass `onSubmit` and `submit` with the label and pending flag, or two to three outlined `choices`, which Enter never sends. The only filled action is submit. `cancel={false}` omits a desktop page's ghost cancel. A failed save keeps the ready form and its draft. `error` shows a failure, `feedback` a notice. A loading read takes the same sections with placeholders and the same submit label. An empty or failed read keeps the way back and offers the next step or retry.
  - A page that keeps the last read passes `stale: { stale, onRetry }`. On refresh failure the mounted form becomes inert; back stays usable. For one line without controls, pass `{ kind: 'notice', message }`, and `loading: true` while it loads.
- `FormGroupsLayout` draws several forms that each save on their own. Each entry in `groups` has its `id`, `title`, `state` and `stale`. `read` shows facts, or values without edit rights. `primary` names the only group with a filled submit.
- `DialogLayout` in `components/shared/dialog-layout` owns the `dialog` root and its one title. Pass `open`, `onOpenChange`, `title`, `description` and `state`. The left-aligned `header` precedes `body`. Only the body scrolls. A ready read can supply one filled `action` and request a ghost cancel. Optional `actions` stay at the bottom of the layer, with 44 px controls on phones. A form passes `{ kind: 'form', form }` with the form state. The embedded form supplies the only actions and takes no header. Loading, empty and failed reads use the same frame.
- `BulkBar` in `components/shared/bulk-bar` belongs inside list `results`. Its `bulk-bar` root is a named toolbar with `count`, `actions`, then `clear`. Supply the selection label, count, actions and `onClear`. Each action has a label, icon and handler. Use `variant="destructive"` for removal and keep its confirmation. The bar floats above the bottom of the page without moving rows. On phones the selection replaces the bottom create action at the same inset. Clearing it restores that action and returns focus there from the bar. Desktop keeps the header action visible. Below 28 rem of available bar width the number sits above the count label and the first icon sits above its action label. The remaining actions go into the menu. This breakpoint depends only on the space for the bar, so changing the count cannot switch layouts. Extra actions live in the overflow menu. Loading keeps the footprint, an empty selection removes the bar and a failure offers retry.
- `PageTabs` draws `page-tabs`. Give the underlined `strip` a label and pass `items` as a named array with literal values for the tab inventory. Use `short` for a phone label and `count` for an optional total per tab. A filter changes the list. A view switch takes a `panel` with its own state. Pass `loading` for the strip placeholder.
- Use `AreaNav` for routes. It shares the underlined row with `PageTabs` and keeps links with `aria-current="page"`. In-page tabs keep arrow-key navigation. Both rows scroll sideways on narrow screens.
- Use `TabsList viewSwitch` with `TabStripSkeleton viewSwitch` in a toolbar or directly beneath `AreaNav`. The compact switch keeps the underline and omits the second divider. When a heading, search or other content separates the rows, keep the full content strip. Use `TabCount` for counts on a `TabsTrigger`.
- `Section` in `components/shared/section` draws `section`: its `content` under an optional `heading` with `count`, one quiet `action` and `note`. Pass the same heading while loading. Density is regular on the page, compact in previews and fact in a record’s facts column. List results, sections and tab panels take a `RegionState`: content, a matching skeleton, an empty reason and next step, or a failure message. A client read supplies its retry. A server read retries the route.
- Use `ChatPage` in `components/shared/chat-page` for a conversation with history. Pass `start` for a new chat. List the threads with `ChatHistoryList`, one `ChatHistoryGroup` per stretch of time (`groupChats` in `lib/ui/chat-history.ts`), and each thread as a `ChatHistoryLink` in a `ChatHistoryItem`, with its time, last line and „Wartet auf dich“. The phone shows recent chats below the introduction, divided and without group labels. On desktop they stay on the left. In a sheet pass its header as `panelHeader` and `width="narrow"` to `ChatConversation` for the `chat-panel` layout without history. Both keep the composer outside the scrolling conversation. Pass the line that the assistant can be wrong as `disclaimer`. Pass `search` for the button beside the desktop column's heading, such as `ChatSearchButton`; the phone uses the header search.
- Use `ChatStart` for the introduction: the greeting and one lead sentence that names what to ask. Only an actionable suggestion gets a panel fill here: `ChatStarters` puts questions from the person's own work in its children, each with the figure it asks about. Use `ChatMessage` for each message, its `state` for a running, stopped or failed answer, and `ChatPrompt` for a task or question. A change the assistant proposes is a `ChatProposal` (`components/shared/chat-proposal`) with one `ChatProposalChange` per change, the notes to check before confirming, a button worded as what confirming does, and „Ändern“, which returns to the composer. Pass `ChatComposer` the draft and `answerPending`. Use each part's loading state while its content loads.
