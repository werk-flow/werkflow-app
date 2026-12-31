# The phone app's design

Read this before you build or change a screen or a control in `apps/mobile`. The app looks like WerkFlow on the web, the same on Android and iPhone ([decision 0013](../decisions/0013-native-mobile-app.md#amendment-2026-12-22-one-look-on-android-and-iphone)). So the `werkflow-design` skill decides colors, words, states and feedback here too. Its components are the web's, and this doc holds what a phone needs instead. [Architecture](architecture.md#phone-app) says how to build, run and change the app.

## How to work

### Build a screen

1. Compose it from the registry, `apps/mobile/src/components/ui/`. Lint refuses a raw text, field, link or touch control anywhere else, however it is imported, and a view that takes a touch itself (Tier 2, `phone/registry-controls` in `eslint-rules/phone-rules.mjs`). A new package that brings such controls joins the rule's list. Of Expo Router's components, only those the rule names are free.
2. Put its content into `Screen`, which keeps the last control clear of the raised clock and a focused field above the keyboard, and takes the `refresh` a pull from the top starts.
3. Give it a place in the stack of the destination it opens from. A link into the closed app must have a way back, so that stack's layout sets its `anchor`. The bar gets a new entry only together with the entry's first screen.
4. Build it once for both phones. Where Android and iOS must differ, the difference goes into a control or the navigation (Tier 2, `phone/no-platform-branch`).

### Add a control

1. Add it together with the first screen that calls it.
2. Let it take what it means, such as a label, a tone or a size step, and no class or style. That way no screen can restyle it. A `View` around it places it.
3. Draw its words with `Text` or `Heading`. They own family, weight, size and color, and offer only the weights whose font files the app ships. Another weight is a [native change](architecture.md#native-changes).
4. Take its measures from the web on `main`, at the phone's width. A touch target is at least 48 × 48 on both phones, even where the web's is 44.
5. Give a control whose state can be `busy` or `mixed` an `accessibilityLabel`. Android would keep „busy“ as its name after the action ended (Tier 2, `phone/state-needs-label`).
6. Show the press on touch-down with a fill, the same on both phones. Only the raised clock sinks a little instead.
7. Only read a text field: the phone holds its text and tells each change, and nothing writes the app's copy back. A phone that lags behind the keyboard would replace what was typed since with older text. `TextField` therefore takes no value (Tier 1). A form sends what the fields told last, not what it drew last (`apps/mobile/src/components/sign-in-form.ts`).

### Large text

People set their phone's text up to 200 % and beyond, and the app follows.

- A box around a text takes a minimum height, never a fixed one. A text wraps instead of being cut off.
- What stands side by side stacks when the text needs the width, as the bar does.
- The notices under the header (`apps/mobile/src/components/notices.tsx`) stand at the head of the page in a large text and scroll with it, because two of them would leave the page no room. The screen reader then reads out one that comes, since the person may be further down.
- A symbol keeps its size. A screen reader skips it, so a word or a label names what it stands for.

### Edges and the keyboard

- The header and the bar own the top and bottom edges, so a screen adds no inset. What covers the bar, such as a sheet, keeps its last control above Android's three buttons, Android's gesture line and the iPhone's home line.
- Android's keyboard lifts the whole app, and the bar hides meanwhile. On iPhone the screen scrolls the field up. On both, the person must reach every field and the button that sends them while the keyboard is open. The phone itself brings only a field's text into view, so `FormScroll` also brings the microphone's row, unless the text is too long to show whole.

### Saved on the phone, or sent

Work without signal has two results, and a screen never mixes them up ([decision 0010](../decisions/0010-offline-field-sync-contract.md)).

- „Auf diesem Gerät gespeichert“ appears once the phone's store holds the work, never on the tap alone.
- „Übertragen“ appears once the server accepted it. „Gespeichert“ alone says neither, so don't write it.
- Unsent work stays visible until it is sent. The app doesn't promise to send while it is closed.

### A refused permission

- Ask when the person starts the action that needs it, never at the app's start.
- A refusal stops only that action. Say what doesn't work now, and keep the rest of the screen usable with what is already entered.
- Once refused for good, the phone doesn't ask again. Offer the way to the app's page in the phone's settings, and check the permission again when the person comes back.

### Dictation

Every multi-line `TextField` has the microphone; a screen cannot leave it out. The row under the text belongs to it from the start, so nothing jumps when it speaks.

- What was typed always stays. Words the field cannot take stand in its row until the person inserts or discards them, or the form closes. A look at another screen costs neither them nor what was typed.
- A form that hides a multi-line field with one answer and shows it again with another stands in a `DictationForm` (`apps/mobile/src/components/ui/dictation-row.tsx`). Without it, words that wait in the row are gone with the field.
- The row says what happened and offers the next step. A new state gets its sentence in `apps/mobile/src/dictation-messages.ts`, worded with the owner.
- The person speaks German into the field they touched, on this phone alone ([decision 0013](../decisions/0013-native-mobile-app.md#amendment-2026-12-30-the-dictation-engine-is-our-own-module)). So there is no setting, no choice of language, no level meter and no sound.
- A phone that cannot dictate says so after the touch, not before. The button stays, because the answer can change with an update or a download.
- No CI phone recognizes German. So the `test` app alone bundles `apps/mobile/e2e/scripted-engine.ts` in place of the phone's engine, and a flow scripts what it hears through `/stand-in/dictation` (Tier 2, `apps/mobile/src/dictation/scripted-engine.test.ts`). Without a script the phone's own module answers. The permission is always the phone's own.

## Accept a screen

Tier 3. Before you hand a screen over, look at it:

- on iPhone, and on Android with the three buttons, plus the gesture line where the lower edge changed;
- in light and dark, at 100 % and 200 % text;
- with the keyboard open, if it has a field;
- without signal, if it reads or writes;
- beside the signed-off picture at double size, every difference named;
- leaving it by the header's arrow, Android's back button and the iPhone's swipe;
- with the screen reader: each control says its name, what it is and its state.

## Never

- Copy a platform's own look: Material patterns, large iOS titles, a system tab bar.
- Replace what the phone does itself: back, the keyboard, permission dialogs, the screen reader.
- Show a web page inside the app in place of a screen.

## Verify your work

1. Run `bun run mobile:typecheck` and `bun run lint apps/mobile`. After a change of the lint rules, add `bun run test:unit lib/conventions/phone-registry-lint.test.ts lib/conventions/phone-app-lint.test.ts`.
2. Drive the [device flows](architecture.md#run-the-app-on-a-device) on both platforms.
