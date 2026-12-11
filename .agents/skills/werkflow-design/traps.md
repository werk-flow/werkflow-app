# Design traps

Engineering facts that break a screen in ways a rendered review does not show. Lint or a test catches some; the rest stay here.

## Hydration and render

- An effect that copies props or state into state can starve under hydration and never commit. Compute the value during render (`ui/no-derived-state-effect`).
- A block element inside `<p>` breaks hydration. That includes `Skeleton`, `Card`, `ErrorText`, `SectionError`, `EmptyState` and `Field` (`ui/no-block-in-paragraph`).
- A client-only button waits for hydration (`useHydrated`).
- `UrlFlashBanner` belongs in the first render. Set from an effect, it loses to the param strip.

## Dialogs and forms

- Build every dialog on `components/ui/dialog.tsx`, `alert-dialog.tsx` or `sheet.tsx`. Live views pause while one is open and catch up on close. A hand-rolled portal loses typed input on refresh.
- `RegisterOpenDialog` sits inside the presence-gated content. In a wrapper body it counts closed dialogs as open and pauses Realtime for the whole app.
- `autoFocus` on a field, or an `onOpenAutoFocus` that only prevents the default, leaves focus on the page behind the dialog.
- A nested dialog form calls `event.stopPropagation()` in its `onSubmit`. React submit events bubble through portals and would submit the outer form too.
- New forms use plain `<form onSubmit>`. The react-hook-form consumers of `components/ui/form.tsx` stay as they are.
- Draw a selected row inside its box (a border and a tint), because a dialog's scroll body clips an outer ring.
- A confirmation whose `onConfirm` answers `Promise.resolve(null)` after starting work fails `ui/confirm-action-stays-open`. A hand-built confirmation calls `event.preventDefault()` first in its `AlertDialogAction`, passes `pending` to the action and `error` to the footer: the primitive closes on activation, so a failure would land in a closed dialog.

## Styles

- An unlayered `*` rule in `app/globals.css` beats every layered utility and disables `border-primary` everywhere. The default border color lives in `@layer base`.
- `app/globals.css` imports Tailwind v4 with `source(none)` and lists the class folders (`tailwind-source.test.ts`). Keep it: automatic detection scans retained test artifacts and times out Turbopack. Use `bg-linear-*`, no `@tailwind`, no `content` array.

## Tests

- The `Banner` dismiss button is „Hinweis schließen“. A plain „Schließen“ collides with page buttons in test locators.
- A freshness test measures from the action to the usable control. A dialog shell is not a usable form.
- A spinner or a generic skeleton as the loading state makes the layout jump when the data lands, and the layout audit records the shift.
