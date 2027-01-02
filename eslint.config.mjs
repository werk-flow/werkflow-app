import { interactionRules } from './eslint-rules/interaction-rules.mjs';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import {
  MEASUREMENT_DIGEST_SUPPORT_FILES,
  playwrightSpecRules,
} from './eslint-rules/playwright-spec-rules.mjs';
import { LAB_DIGEST_SUPPORT_FILES } from './eslint-rules/playwright-wait-rules.mjs';
import { fieldSyncRules } from './eslint-rules/field-sync-rules.mjs';
import { packageRules } from './eslint-rules/package-rules.mjs';
import { phoneRules } from './eslint-rules/phone-rules.mjs';
import { planningRules } from './eslint-rules/planning-rules.mjs';
import { qualityRules } from './eslint-rules/quality-rules.mjs';
import { compileOnlyReactCode } from './eslint-rules/react-compiler-gate.mjs';
import { realtimeRules } from './eslint-rules/realtime-rules.mjs';
import { toolingCatchRules } from './eslint-rules/tooling-catch-rules.mjs';
import { testHygieneRules } from './eslint-rules/test-hygiene-rules.mjs';
import { uiRules } from './eslint-rules/ui-rules.mjs';
import {
  COMPONENT_FILE_LINE_LIMIT,
  FUNCTION_LINE_LIMIT,
  MODULE_LINE_LIMIT,
} from './eslint-rules/size-caps.mjs';

// ENFORCEMENT LADDER TIER 2 (docs/decisions/0005-enforcement-ladder.md).
// ESLint flat config does NOT merge `no-restricted-syntax` across blocks: the
// last matching block REPLACES the rule. Every block below therefore composes
// its complete selector list from the shared sets here. When adding a rule,
// add the selector to a set (or a new set) and recheck every block that should
// carry it — never add a lone block with a partial list, it silently disables
// the others for its files.

// Auth session scope: a bare signOut() defaults to GLOBAL and revokes the
// user's sessions on every device. One bare call in a harness helper failed
// four full certifications; the /auth/callback variant was a real cross-device
// logout bug.
const authSelectors = [
  {
    selector: 'CallExpression[callee.property.name="signOut"][arguments.length=0]',
    message:
      "signOut() without an explicit scope defaults to 'global' and revokes the user's sessions on every device. Pass { scope: 'local' } (or a deliberate 'global'/'others' with a comment). See decision 0005.",
  },
];

// The strict zod uuid check (RFC 4122 version and variant nibbles) rejects the
// hand-made production organization ids, so a validator that used it returned
// invalid_input for those tenants without logging. A hand-written uuid regex
// drifts the same way (a strict one refused production timeline cursors). The
// app-wide validator is uuidSchema or isUuid from lib/validation/uuid.ts, which
// the contracts package's uuid.ts holds with its named exception after the
// product block; the Deno edge functions, which cannot import it, keep only the
// zod bans.
const uuidSelectors = [
  {
    selector:
      'CallExpression[callee.property.name="uuid"][callee.object.type="CallExpression"][callee.object.callee.property.name="string"]',
    message:
      "z.string().uuid() is strict RFC 4122 and rejects real production ids. Import { uuidSchema } from '@/lib/validation/uuid'.",
  },
  {
    selector: 'CallExpression[callee.object.name="z"][callee.property.name="uuid"]',
    message:
      "z.uuid() is strict RFC 4122 and rejects real production ids. Import { uuidSchema } from '@/lib/validation/uuid'.",
  },
  {
    // A regex literal with an eight-character group followed by a dash, in any spelling of the hex class.
    selector: 'Literal[regex.pattern=/\\{8\\}(?:\\(\\?:)?-/]',
    message:
      "A hand-written uuid pattern drifts from the app-wide rule and can refuse real production ids. Use isUuid or uuidSchema from '@/lib/validation/uuid'.",
  },
];

const alwaysOnSelectors = [...authSelectors, ...uuidSelectors];

// A leaked ref could send test writes to customer data. scripts/ is exempt
// because the one-way Auth sync reads production settings.
const prodRefMessage =
  'Keep the production Supabase project ref out of app and test code. Use the local stack or staging for tests (docs/technical/environments.md).';
const prodRefSelectors = [
  {
    selector: 'Literal[value=/jbgaqpdjauzoocplgdsn/]',
    message: prodRefMessage,
  },
  {
    selector: 'TemplateElement[value.raw=/jbgaqpdjauzoocplgdsn/]',
    message: prodRefMessage,
  },
];

// Realtime ownership (client freshness contract, docs/technical/
// realtime-and-caching.md): the central provider is the only subscription,
// auth-listener, and focus/visibility catch-up owner.
const channelSelector = {
  selector: 'CallExpression[callee.property.name="channel"]',
  message:
    'Realtime channels are owned by components/realtime/realtime-provider.tsx (client freshness contract rule 1). Consume useLiveView() or useRealtimeRouterRefresh() instead of opening a channel.',
};
const authListenerSelector = {
  selector: 'CallExpression[callee.property.name="onAuthStateChange"]',
  message:
    'Auth-state listeners are owned by the Realtime provider. Ad-hoc listeners create duplicate catch-up races (client freshness contract rule 1).',
};
const visibilitySelector = {
  selector: 'CallExpression[callee.property.name="addEventListener"][arguments.0.value="visibilitychange"]',
  message:
    "Visibility catch-up is a Realtime-provider concern (client freshness contract rule 2). New surfaces inherit the provider's coalesced catch-up instead of registering their own listener.",
};
const focusSelector = {
  selector: 'CallExpression[callee.property.name="addEventListener"][arguments.0.value="focus"]',
  message:
    'Window-focus catch-up is a Realtime-provider concern (client freshness contract rule 2); for element focus use the React onFocus prop.',
};
// Pending state binds to the awaited server call, never a router transition
// (docs/technical/realtime-and-caching.md#add-a-mutation).
// useServerAction (hooks/use-server-action.ts) is the sanctioned submit path.
const asyncTransitionSelectors = [
  {
    selector: 'CallExpression[callee.name="startTransition"] > ArrowFunctionExpression[async=true]',
    message:
      'Async startTransition callbacks entangle pending state with router transitions. Use useServerAction (hooks/use-server-action.ts) for the server call and keep router.refresh() fire-and-forget (docs/technical/realtime-and-caching.md#add-a-mutation).',
  },
  {
    selector: 'CallExpression[callee.name="startTransition"] > FunctionExpression[async=true]',
    message:
      'Async startTransition callbacks entangle pending state with router transitions. Use useServerAction (hooks/use-server-action.ts) for the server call and keep router.refresh() fire-and-forget (docs/technical/realtime-and-caching.md#add-a-mutation).',
  },
  {
    selector: 'CallExpression[callee.property.name="startTransition"] > ArrowFunctionExpression[async=true]',
    message:
      'Async startTransition callbacks entangle pending state with router transitions. Use useServerAction (hooks/use-server-action.ts) for the server call and keep router.refresh() fire-and-forget (docs/technical/realtime-and-caching.md#add-a-mutation).',
  },
  {
    selector: 'CallExpression[callee.property.name="startTransition"] > FunctionExpression[async=true]',
    message:
      'Async startTransition callbacks entangle pending state with router transitions. Use useServerAction (hooks/use-server-action.ts) for the server call and keep router.refresh() fire-and-forget (docs/technical/realtime-and-caching.md#add-a-mutation).',
  },
];

// No polling: setInterval is its own rule, realtime/no-interval
// (eslint-rules/realtime-rules.mjs), with its allow list below.
const realtimeSelectors = [
  channelSelector,
  authListenerSelector,
  visibilitySelector,
  focusSelector,
  ...asyncTransitionSelectors,
];

// UI/UX consolidation canon (werkflow-design skill): registry components own
// date/time/number entry, entity selection, disclosure, and feedback. The
// migration sessions cleared every call site; these are hard errors so new
// violations cannot land.
const registrySelectors = [
  {
    // Ten hand-built search fields had drifted apart (icon offsets, heights,
    // a missing name, a clear button on one list only) by the rendered review
    // of 2026-10-02; the magnifier now belongs to the one search field.
    selector:
      'ImportDeclaration[source.value="lucide-react"] > ImportSpecifier[imported.name=/^Search(Icon)?$/]',
    message:
      'A search field is SearchInput (components/ui/search-input): it owns the magnifier, the clear button and the pending spinner. See the werkflow-design skill registry.',
  },
  {
    selector: 'JSXAttribute[name.name="type"][value.value="date"]',
    message:
      'Native date inputs are banned — use DatePicker (components/ui/date-picker). See the werkflow-design skill registry.',
  },
  {
    selector: 'JSXAttribute[name.name="type"][value.value="datetime-local"]',
    message:
      'Native datetime inputs are banned — use DatePicker + TimeInput (components/ui). See the werkflow-design skill registry.',
  },
  {
    selector: 'JSXAttribute[name.name="type"][value.value="month"]',
    message:
      'Native month inputs are banned — use MonthPicker (components/ui/month-picker). See the werkflow-design skill registry.',
  },
  {
    selector: 'JSXAttribute[name.name="type"][value.value="week"]',
    message:
      'Native week inputs are banned — pick a date with DatePicker or a month with MonthPicker. See the werkflow-design skill registry.',
  },
  {
    selector: 'JSXAttribute[name.name="type"][value.value="checkbox"]',
    message:
      'Native checkboxes are banned — use Checkbox (components/ui/checkbox) with a Label. See the werkflow-design skill registry.',
  },
  {
    selector: 'JSXAttribute[name.name="type"][value.value="radio"]',
    message:
      'Native radios are banned — use shadcn Select for a short fixed choice or Tabs for a segmented one. See the werkflow-design skill registry.',
  },
  {
    selector: 'JSXAttribute[name.name="type"][value.value="range"]',
    message:
      'Native range sliders are banned — use QuantityStepper or a registered stepper. See the werkflow-design skill registry.',
  },
  {
    selector: 'JSXAttribute[name.name="role"][value.value="alert"]',
    message:
      'Raw role="alert" outside components/ui: inline errors render through ErrorText, region failures through SectionError, global feedback through Banner (feedback canon, no silent failures).',
  },
  {
    selector: 'JSXAttribute[name.name="type"][value.value="time"]',
    message:
      'Native time inputs are banned — use TimeInput (components/ui/time-input). See the werkflow-design skill registry.',
  },
  {
    selector: 'JSXAttribute[name.name="type"][value.value="number"]',
    message:
      'Raw number inputs are banned — use QuantityStepper, DurationHoursInput, or Input with inputMode="decimal". See the werkflow-design skill registry.',
  },
  {
    selector: 'JSXOpeningElement[name.name="select"]',
    message:
      'Native <select> is banned — use SearchableSelect or the shadcn Select per the werkflow-design skill registry.',
  },
  {
    // The browser draws a <datalist> popup in its own style, outside the
    // tokens, the dialog layer and the Field wiring (rendered review 2026-10-15).
    selector: 'JSXOpeningElement[name.name="datalist"]',
    message:
      'Native <datalist> is banned — offer suggestions through SearchableSelect (components/ui/searchable-select), with the typed text as an option where free text is allowed, per the werkflow-design skill registry.',
  },
  {
    selector: 'JSXOpeningElement[name.name="details"]',
    message:
      'Native <details> is banned — use FormDisclosure (components/ui/form-disclosure) per the werkflow-design skill registry.',
  },
  {
    selector: 'JSXOpeningElement[name.name="summary"]',
    message:
      'Native <summary> is banned — use FormDisclosure (components/ui/form-disclosure) per the werkflow-design skill registry.',
  },
];

// JSX expression literals carry the same static meaning as quoted attributes.
// Keep one restriction definition so adding a native type covers every spelling.
registrySelectors.push(
  ...registrySelectors.flatMap((restriction) => {
    const match = restriction.selector.match(
      /^JSXAttribute\[name\.name="([^"]+)"\]\[value\.value="([^"]+)"\]$/,
    );
    if (!match) return [];
    const [, attribute, value] = match;
    return [
      {
        ...restriction,
        selector: `JSXAttribute[name.name="${attribute}"] > JSXExpressionContainer > Literal[value="${value}"]`,
      },
      {
        ...restriction,
        selector: `JSXAttribute[name.name="${attribute}"] > JSXExpressionContainer > TemplateLiteral[expressions.length=0] > TemplateElement[value.raw="${value}"]`,
      },
    ];
  }),
);

// Styling canon (werkflow-design skill): the radius scale stops at rounded-lg
// (rounded-full stays legitimate for avatars/dots), colors come from tokens in
// app/globals.css, and gradients use the Tailwind v4 syntax if ever sanctioned.
// The page column is a primitive (components/shared/page-shell.tsx): every page
// renders PageShell → PageHeader → PageBody. Hand-rolled copies drift apart and
// lose the padding or the scroll region.
const shellSelectors = [
  {
    selector: 'Literal[value=/\\bh-full (min-w-0 )?flex-col overflow-hidden\\b/]',
    message:
      'Hand-rolled page column. Render PageShell → PageHeader → PageBody from components/shared/page-shell (design canon, Density and layout).',
  },
  {
    selector: 'Literal[value=/\\bflex-1 overflow-(y-)?auto p-4 sm:p-6\\b/]',
    message:
      'Hand-rolled page scroll region. Render PageBody from components/shared/page-shell (design canon, Density and layout).',
  },
  {
    // Six screens outside the app shell had drifted apart (no vertical
    // padding, no logo, three backgrounds) by the rendered review of 2026-10-02.
    selector: 'Literal[value=/\\bmin-h-dvh\\b.*\\bjustify-center\\b|\\bjustify-center\\b.*\\bmin-h-dvh\\b/]',
    message:
      'Hand-rolled full-screen frame. Render StandaloneScreen from components/shared/standalone-screen (design canon, Density and layout).',
  },
  {
    // Also rejects the legacy title recipe in class constants outside JSX.
    selector: 'Literal[value=/font-semibold uppercase tracking-wide text-muted-foreground/]',
    message:
      'Hand-written detail card title. Render SectionTitle from components/shared/section-title (design canon, Density and layout).',
  },
];

// Hover fidelity (design canon, Loading states): a row hovers only through the
// `interactive` flag of TableRow / ListRow, so a skeleton row and the loaded
// row cannot disagree. The class literal itself is the defect; components/ui
// owns the one token. State
// tints layered on an interactive row (selected, dragged) live in named
// module constants, not in the row's className literal.
const hoverSelectors = [
  {
    selector: 'Literal[value=/hover:bg-hover.50/]',
    message:
      'Row hover comes only from TableRow / ListRow `interactive` (design canon, Loading states). Render the row through the primitive (ListRow asChild for links) instead of the class literal.',
  },
  {
    selector: 'TemplateElement[value.raw=/hover:bg-hover.50/]',
    message:
      'Row hover comes only from TableRow / ListRow `interactive` (design canon, Loading states). Render the row through the primitive (ListRow asChild for links) instead of the class literal.',
  },
  {
    selector:
      'JSXOpeningElement[name.name=/^(TableRow|ListRow)$/] > JSXAttribute[name.name="className"] Literal[value=/cursor-pointer|hover:/]',
    message:
      'TableRow / ListRow take `interactive` (true or "select") instead of cursor and hover classes, so skeleton rows inherit the same behavior (design canon, Loading states).',
  },
];

// Focus rings are 2px without offsets (werkflow-design: shape, depth, and
// focus). JSX product files only: the two shadcn close buttons under
// components/ui keep theirs.
const focusRingSelectors = [
  {
    selector: 'Literal[value=/ring-offset-/]',
    message:
      'Focus rings are 2px without offsets (werkflow-design skill: shape, depth, and focus). Drop the ring-offset class.',
  },
  {
    selector: 'TemplateElement[value.raw=/ring-offset-/]',
    message:
      'Focus rings are 2px without offsets (werkflow-design skill: shape, depth, and focus). Drop the ring-offset class.',
  },
];

// Status and neutral colors come from the semantic tokens in app/globals.css
// (success, warning, info, destructive, muted). JSX product files only; the
// shadcn primitives under components/ui keep their own palette.
const PALETTE_HUES =
  'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone';
const PALETTE_CLASS = String.raw`\b(bg|text|border|ring|fill|stroke|from|to|via|divide|outline|decoration|placeholder|shadow)-(${PALETTE_HUES})-[0-9]`;
const paletteSelectors = [
  {
    selector: `Literal[value=/${PALETTE_CLASS}/]`,
    message:
      "Numbered palette classes are banned in product JSX: use the semantic tokens in app/globals.css (bg-success-soft, text-warning-text, text-destructive, bg-muted, ...) per the werkflow-design skill's Color section.",
  },
  {
    selector: `TemplateElement[value.raw=/${PALETTE_CLASS}/]`,
    message:
      "Numbered palette classes are banned in product JSX: use the semantic tokens in app/globals.css (bg-success-soft, text-warning-text, text-destructive, bg-muted, ...) per the werkflow-design skill's Color section.",
  },
];

// One page title, one style (design canon, Density and layout): the h1 of an
// authenticated page is rendered by PageHeader, so a page cannot grow its own
// title size. Named exceptions below: the calendar header (bound
// to container state, canon "Loading states") and the full-screen states
// outside the app shell.
const headingSelectors = [
  {
    selector: 'JSXOpeningElement[name.name="h1"]',
    message:
      'Raw <h1>: an authenticated page renders its title through PageHeader (components/shared/page-header); a subpage of an area uses <h2> (werkflow-design skill: Density and layout).',
  },
];

// One main landmark per screen (axe landmark-no-duplicate-main): the app
// shell and StandaloneScreen render it, a page renders its content inside.
// A service case detail and the prestart onboarding page each nested a
// second <main> (UI audit of 2026-10-15).
const landmarkSelectors = [
  {
    selector: 'JSXOpeningElement[name.name="main"]',
    message:
      'The app shell, StandaloneScreen and SupportFrame own the one <main> landmark of a screen; render a <div> or <section> inside (werkflow-design skill: Density and layout).',
  },
];

// An invalid submit marks its fields and focuses the first through
// focusFirstInvalidField (lib/ui/field-validation.ts), the one home of focus
// by control id. 63 validation paths focused a control by hand, one of them a
// recipient picker whose message showed in the submit error instead of its
// Field (UI audit of 2026-10-15).
const validationFocusSelectors = [
  {
    selector:
      'CallExpression[callee.property.name="focus"][callee.object.callee.property.name=/^(getElementById|querySelector)$/]',
    message:
      'Focus a field through focusFirstInvalidField (lib/ui/field-validation) with the error on its Field; the submit stays enabled (werkflow-design skill: Forms).',
  },
];

// A running action is `Button pending` (components/ui/button), which disables
// the button, sets aria-busy and puts the spinner in the leading icon's place.
// A Spinner swapped in by hand drifts from it (the field work pack's clock
// button, UI audit of 2026-10-15).
const buttonSpinnerSelectors = [
  {
    selector:
      'JSXElement[openingElement.name.name=/^(Button|PlainButton|AlertDialogAction|AlertDialogCancel)$/] JSXOpeningElement[name.name="Spinner"]',
    message:
      'A running action is `Button pending={flag}` with its plain icon: the button shows the spinner in the icon place itself (werkflow-design skill: Loading states).',
  },
];

// Dialog widths are the `size` prop of DialogContent (components/ui/dialog),
// so dialogs cannot drift into arbitrary widths. The two full-window viewers override the width with
// `!max-w-none`, which this pattern leaves alone.
const dialogSizeSelectors = [
  {
    selector:
      'JSXOpeningElement[name.name="DialogContent"] > JSXAttribute[name.name="className"] Literal[value=/(^| )([a-z]+:)?max-w-/]',
    message:
      'Dialog width comes from the `size` prop of DialogContent (sm, md, lg, xl, 2xl, 3xl, 4xl), not from a max-w class (werkflow-design skill: Long forms in dialogs).',
  },
];

// A dialog's first focus goes to its first control or to the dialog itself.
// A handler that only prevents the default leaves focus on the page's trigger,
// so Tab never enters the dialog (rendered dialog audit). A dialog that must
// not focus its first control passes `initialFocus="dialog"` to DialogContent.
const dialogFocusMessage =
  'An onOpenAutoFocus handler that only calls preventDefault leaves focus outside the dialog. Keep the default (first control) or pass initialFocus="dialog" to DialogContent (werkflow-design skill: Long forms in dialogs).';
const dialogFocusSelectors = [
  {
    selector:
      'JSXAttribute[name.name="onOpenAutoFocus"] > JSXExpressionContainer > :function[body.type="CallExpression"][body.callee.property.name="preventDefault"]',
    message: dialogFocusMessage,
  },
  {
    selector:
      'JSXAttribute[name.name="onOpenAutoFocus"] > JSXExpressionContainer > :function[body.body.length=1][body.body.0.expression.callee.property.name="preventDefault"]',
    message: dialogFocusMessage,
  },
];

// A link inside running text is a TextLink (components/ui/text-link), which is
// always underlined: next to muted text the link color alone is not told
// apart in every theme (axe link-in-text-block, rendered audit). The selector
// finds a raw `Link` or `a` whose parent element also holds visible text.
const textLinkSelectors = [
  {
    selector:
      ':matches(JSXElement, JSXFragment):has(> JSXText[value=/\\S/]) > JSXElement > JSXOpeningElement[name.name=/^(Link|a)$/]',
    message:
      'A link inside running text is a TextLink (components/ui/text-link): it stays underlined, so it is told apart from the text without color (werkflow-design skill: Component registry).',
  },
];

// The token pairs of app/globals.css meet 4.5:1 (lib/ui/contrast-contracts.test.ts);
// a token text color at reduced opacity does not, and the rendered axe pass
// found it on muted labels, counts and separators. `text-sm/6` (size with
// line height) and the viewer's white-on-black stay allowed.
// esquery reads a regex up to its next slash, so `\x2f` stands for the slash.
const textOpacityPattern =
  '/(^| )([a-z0-9-]+:)*!?text-(?!(xs|sm|base|lg|[0-9]?xl|white|black)\\x2f)[a-z-]+\\x2f[0-9]+( |$)/';
const textOpacitySelectors = [
  {
    selector: `Literal[value=${textOpacityPattern}]`,
    message:
      'A token text color at reduced opacity falls below the contrast of its token pair (axe color-contrast). Use the token itself, such as text-muted-foreground (werkflow-design skill: Color).',
  },
  {
    selector: `TemplateElement[value.raw=${textOpacityPattern}]`,
    message:
      'A token text color at reduced opacity falls below the contrast of its token pair (axe color-contrast). Use the token itself, such as text-muted-foreground (werkflow-design skill: Color).',
  },
];

// Sideways scrolling belongs to the named scroll regions of the registry
// (components/ui/scroll-region): the calendar surfaces, tab strips, area navs
// and tables from the tablet breakpoint. A page that scrolls sideways anywhere
// else hides what it cuts off, and the layout audit fails on an unnamed
// scroller. `overflow-auto` sets both axes, so a vertical list says
// `overflow-y-auto`; the marker itself is set by the registry, never by a page.
const scrollMessage =
  'A sideways scroller is a ScrollRegion with a canon name (components/ui/scroll-region); a vertical list uses overflow-y-auto (werkflow-design skill: Density and layout).';
const scrollClassPattern = '/(^| )([a-z0-9-]+:)*!?overflow(-x)?-(auto|scroll)( |$)/';
const scrollSelectors = [
  { selector: `Literal[value=${scrollClassPattern}]`, message: scrollMessage },
  { selector: `TemplateElement[value.raw=${scrollClassPattern}]`, message: scrollMessage },
  { selector: 'JSXAttribute[name.name="data-scroll-region"]', message: scrollMessage },
  { selector: 'CallExpression[callee.name="scrollRegion"]', message: scrollMessage },
  {
    selector: 'Property[key.name=/^overflow(X)?$/][value.value=/^(auto|scroll)$/]',
    message: scrollMessage,
  },
];

// Class-string bans of the styling canon, each in its Literal and its
// TemplateElement spelling, for every product file (the registry included):
// - viewport heights: `h-screen` and any `vh` length (`max-h-[80vh]`,
//   `calc(100vh-3rem)`) crop a phone page behind the browser chrome; the
//   dynamic units (`dvh`) follow it. A bottom sheet at `max-h-[80vh]` and the
//   document library's `100vh` floor were found by the UI audit of 2026-10-15.
// - radius: the scale stops at rounded-lg for every corner (`rounded-t-xl`,
//   `rounded-[4px]` and the 2xl/3xl spellings were all in use), and a bare
//   `rounded` has no rule at all.
// - shadow: only `shadow-float` and `shadow-pop` exist; Tailwind's own steps
//   render nothing.
// - hex: an arbitrary hex value under any utility (`shadow-[#…]`,
//   `from-[#…]`) or arbitrary property (`[color:#…]`).
// - type scale: an arbitrary font size (`text-[10px]`, 88 sites below 12 px)
//   leaves the scale, and a step the theme does not declare (`text-3xl`) has
//   no rule at all.
// - font roles: a page never names a font; the theme and figureClass do.
// - focus: the registry's focus utilities own the indicator, so no
//   `focus…:border-ring` or `border-primary` on focus.
const viewportHeightMessage =
  'Viewport-height layouts use dynamic viewport units (h-dvh, min-h-dvh, max-h-[80dvh]) so mobile browser chrome cannot crop or extend the page (werkflow-design skill: Density and layout).';
const radiusMessage =
  'The corners are rounded-xs (a ticked box), rounded-sm (a pill, a calendar entry), rounded-md (a control) and rounded-lg (a card, a menu, a dialog); rounded-full stays for avatars, dots and count badges (werkflow-design skill: Shape, type and focus).';
const shadowMessage =
  'Only what floats over the page casts a shadow: shadow-float for a message or a floating button, shadow-pop for a menu, a panel or a dialog. A card has a border (werkflow-design skill: Shape, type and focus).';
const hexClassMessage =
  'Arbitrary hex color classes are banned — use the tokens in app/globals.css (werkflow-design skill: color system).';
const typeScaleMessage =
  'This font size is no step of the type scale in app/globals.css (text-2xs to text-2xl): an arbitrary or undeclared size renders nothing or breaks the hierarchy. The smallest step for a sentence is text-xs (12 px) (werkflow-design skill: Shape, depth, and focus).';
const fontRoleMessage =
  'A font comes with its role: text is the default, a heading element and a card title take the heading font, figureClass (components/ui/figure.ts) the figure font. Numbers that compare stay in the text font with tabular-nums (werkflow-design skill: Shape, type and focus).';
const focusBorderMessage =
  'The focus utilities in the registry draw the indicator: drop the focus border color (werkflow-design skill: Shape, type and focus).';
const classBans = [
  [String.raw`h-screen|[0-9]vh\b`, viewportHeightMessage],
  [String.raw`(^|[\s:!])rounded(-[a-z]{1,2})?-([2-4]?xl|\[)`, radiusMessage],
  [String.raw`(^|[\s:!])shadow-([2-4]?xs|sm|md|[2-4]?x?l|lg)(\s|$)`, shadowMessage],
  [String.raw`-\[#|\[[a-z-]+:#`, hexClassMessage],
  [String.raw`(^|[\s:!])text-\[[0-9.]+(px|rem|em)?\]`, typeScaleMessage],
  [String.raw`(^|[\s:!])text-([3-9]|[1-9][0-9])xl\b`, typeScaleMessage],
  [String.raw`(focus|focus-visible|focus-within|has-focus):border-(ring|primary)`, focusBorderMessage],
];
const classBanSelectors = ([pattern, message]) => [
  { selector: `Literal[value=/${pattern}/]`, message },
  { selector: `TemplateElement[value.raw=/${pattern}/]`, message },
];
/**
 * `rounded` is also an English word („each rounded once“), so the bare class fails only where a string holds
 * classes: in a `className`, in a class helper's call, or beside another utility.
 */
const bareRadius = String.raw`(^|[\s:!])rounded(\s|$)`;
const bareRadiusSelectors = [
  ...[
    'JSXAttribute[name.name=/[cC]lassName$/]',
    'CallExpression[callee.name=/^(cn|cva|plainButtonClassName)$/]',
  ].flatMap((place) => [
    { selector: `${place} Literal[value=/${bareRadius}/]`, message: radiusMessage },
    { selector: `${place} TemplateElement[value.raw=/${bareRadius}/]`, message: radiusMessage },
  ]),
  ...classBanSelectors([
    String.raw`^(?=[\s\S]*(^|[\s:!])(bg|text|border|size|[hwpm][xytrbl]?)-[a-z0-9])[\s\S]*(^|[\s:!])rounded(\s|$)`,
    radiusMessage,
  ]),
];
/** Off only in the figure role's home, components/ui/figure.ts. */
const fontRoleSelectors = classBanSelectors([
  String.raw`(^|[\s:!])(font-(sans|serif|mono|heading|figure)\b|font-\[|text-figure-)`,
  fontRoleMessage,
]);
const stylingSelectors = [
  ...classBans.flatMap(classBanSelectors),
  ...bareRadiusSelectors,
  ...fontRoleSelectors,
  {
    selector: 'Literal[value=/bg-gradient-/]',
    message:
      'Tailwind v3 gradient syntax — this app is Tailwind v4 (bg-linear-*), and gradients are off-canon anyway (werkflow-design skill).',
  },
];

// The bottom-right corner of every authenticated page belongs to the clock
// button. A page action that floats there (the service lists' create buttons,
// found in the rendered review of 2026-10-02) sits under it on a phone, so
// page actions live in the page header or the subpage toolbar. Named floating
// layers: the clock button, the mobile navigation drawer, the calendar's
// side panels, and the two drag previews that follow the pointer.
const FIXED_POSITION = String.raw`(^|\s)([a-z0-9-]+:)*fixed(\s|$)`;
const floatingSelectors = [
  {
    selector: `Literal[value=/${FIXED_POSITION}/]`,
    message:
      'Fixed positioning is reserved for the named floating layers (clock button, navigation drawer, calendar panels, drag previews). Put a page action in PageHeader or the subpage toolbar (werkflow-design skill: Density and layout).',
  },
  {
    selector: `TemplateElement[value.raw=/${FIXED_POSITION}/]`,
    message:
      'Fixed positioning is reserved for the named floating layers (clock button, navigation drawer, calendar panels, drag previews). Put a page action in PageHeader or the subpage toolbar (werkflow-design skill: Density and layout).',
  },
];
const floatingLayerFiles = [
  'components/clock-fab.tsx',
  'components/sidebar/app-shell.tsx',
  'components/sidebar/mobile-drawer.tsx',
  'components/kalender/dispatch-panel.tsx',
  'components/kalender/parkplatz-panel.tsx',
  'components/kalender/drag-engine/drag-engine.tsx',
  'components/dokumente/document-library-table-drag-badge.tsx',
];

// Dates are stored as YYYY-MM-DD and read as 01.09.2026. The time area and
// the planning conflicts rendered the stored value as text (rendered review
// of 2026-10-02); a field whose name ends in Date, From or Until is a stored
// date, so the JSX text spellings of rendering one directly are rejected.
const dateTextSelectors = [
  {
    selector: 'JSXElement > JSXExpressionContainer > MemberExpression[property.name=/(Date|From|Until)$/]',
    message:
      'A stored YYYY-MM-DD date rendered as text. Format it with formatGermanDate (lib/utils) so people read 01.09.2026 (werkflow-design skill: German copy).',
  },
  {
    selector:
      'JSXElement > JSXExpressionContainer > ConditionalExpression > TemplateLiteral > MemberExpression[property.name=/(Date|From|Until)$/]',
    message:
      'A stored YYYY-MM-DD date rendered as text. Format it with formatGermanDate (lib/utils) so people read 01.09.2026 (werkflow-design skill: German copy).',
  },
  {
    selector:
      'JSXElement > JSXExpressionContainer > ConditionalExpression > BinaryExpression[operator="+"] > MemberExpression[property.name=/(Date|From|Until)$/]',
    message:
      'A stored YYYY-MM-DD date rendered as text. Format it with formatGermanDate (lib/utils) so people read 01.09.2026 (werkflow-design skill: German copy).',
  },
];

// Dates and clock times have two homes: packages/domain/src/berlin.ts owns the
// Europe/Berlin zone and its date arithmetic, packages/copy/src/berlin-labels.ts the
// German labels, which the web takes from lib/utils.ts.
// An inline toLocale*String or Intl.DateTimeFormat copy drifts to the
// browser's or the server's time zone and from the other copies
// (code-quality.md). A toLocaleString call counts when it passes a date
// option; number formatting stays free. The zone may appear as a type.
const dateTimeHomes = ['packages/copy/src/berlin-labels.ts', 'packages/domain/src/berlin.ts'];
const dateTimeLabelMessage =
  'Format a date or time with formatBerlin(value, style), formatBerlinTime or formatGermanDate (lib/utils), or formatLocalCalendarDay for a local calendar day; formatBerlinLocalDateTime for a time input value. One home per formatter (code-quality.md).';
const timeOfDaySelectors = [
  {
    selector: 'CallExpression[callee.property.name=/^toLocale(Date|Time)String$/]',
    message: dateTimeLabelMessage,
  },
  {
    selector:
      'CallExpression[callee.property.name="toLocaleString"]:has(Property[key.name=/^(era|year|month|day|weekday|hour|minute|second|dateStyle|timeStyle|timeZone|timeZoneName|hour12|hourCycle)$/])',
    message: dateTimeLabelMessage,
  },
  {
    selector:
      ':matches(NewExpression, CallExpression)[callee.object.name="Intl"][callee.property.name="DateTimeFormat"]',
    message: dateTimeLabelMessage,
  },
  {
    selector: ':not(TSLiteralType) > Literal[value="Europe/Berlin"]',
    message:
      'The zone has one home: BERLIN_TIME_ZONE and the Berlin date helpers in packages/domain/src/berlin.ts (getBusinessTodayIso, formatBerlinLocalDate, resolveBerlinWallTime, addLocalDays).',
  },
];

// Color literals in component code: a raw hex or functional color value
// escapes the arbitrary-class ban above. JSX files only; test fixtures may hold hex.
const colorLiteralSelectors = [
  {
    selector: 'Literal[value=/^#[0-9a-fA-F]{3,8}$/]',
    message:
      'Hex color literals belong in app/globals.css as tokens; components reference var(--token) (werkflow-design skill: color system).',
  },
  // Functional colour literals in class strings, style values and <style>
  // strings, which the hex rule above does not see.
  {
    selector: String.raw`Literal[value=/\b(?:rgba?|hsla?|oklch|oklab)\(/]`,
    message:
      'Functional colour literals (rgb, rgba, hsl, oklch) belong in app/globals.css as tokens; use the calendar or semantic token classes (werkflow-design skill: color system).',
  },
  {
    selector: String.raw`TemplateElement[value.raw=/\b(?:rgba?|hsla?|oklch|oklab)\(|(?:^|[^\w-])#[0-9a-fA-F]{6}\b/]`,
    message:
      'Colour literals inside template strings (embedded styles, gradients) belong in app/globals.css as tokens (werkflow-design skill: color system).',
  },
];

// Busy signals (werkflow-design skill, "Loading states"): a placeholder is
// Skeleton and a running action is Spinner or `Button pending`, which carry
// the data-slot and aria-busy the settle step waits on
// (lib/testing/spec-support/busy-signals.ts). The app shell once pulsed
// through hand-built divs that no attribute named, so the visual settle had to
// wait on an animation class. A live status that pulses uses `animate-live`.
const busySignalMessage =
  'Render Skeleton for a placeholder and Spinner or Button pending for a running action (werkflow-design skill: Loading states). A live status that pulses uses animate-live.';
const busySignalSelectors = [
  { selector: 'Literal[value=/\\banimate-(pulse|spin)\\b/]', message: busySignalMessage },
  { selector: 'TemplateElement[value.raw=/\\banimate-(pulse|spin)\\b/]', message: busySignalMessage },
  {
    selector:
      'ImportDeclaration[source.value="lucide-react"] > ImportSpecifier[imported.name=/^Loader2(Icon)?$/]',
    message: busySignalMessage,
  },
  // A browser-only `dynamic` renders its `loading` in server HTML and until its
  // chunk arrives. Without one, its content drew in later with no busy signal,
  // under a page that looked settled (the billing section, Servicefall).
  {
    selector:
      'CallExpression[callee.name="dynamic"] > ObjectExpression:has(> Property[key.name="ssr"][value.value=false]):not(:has(> Property[key.name="loading"]))',
    message:
      'A browser-only dynamic (`ssr: false`) names its `loading`: a Skeleton where its content will draw, or `() => null` for a dialog or hint that is closed until asked (werkflow-design skill: Loading states).',
  },
];

// Tests settle on the busy attributes, never on an animation class: a class
// wait misses a busy control and blocks forever on a decorative pulse.
const testBusySelectors = [
  {
    selector: 'Literal[value=/\\banimate-(pulse|spin)\\b/]',
    message:
      'Settle on the busy attributes (lib/testing/spec-support/busy-signals.ts), never on an animation class.',
  },
  {
    selector: 'TemplateElement[value.raw=/\\banimate-(pulse|spin)\\b/]',
    message:
      'Settle on the busy attributes (lib/testing/spec-support/busy-signals.ts), never on an animation class.',
  },
];

// A mutation step helper returns `Persisted<Row>`, which only the readers in
// tests/golden/support/db/ build (testing.md, "Spec checklist"): a cast would
// pass a screen or URL value off as a database read, and `persisted()` used
// outside db/ would brand one without reading.
const persistedCastSelectors = [
  {
    selector:
      'TSAsExpression > TSTypeReference[typeName.name=/^Persisted/], TSTypeAssertion > TSTypeReference[typeName.name=/^Persisted/]',
    message:
      'Never cast to Persisted: return the row a reader in tests/golden/support/db/ read back after the save.',
  },
];
const persistedImportSelectors = [
  {
    selector: 'ImportSpecifier[imported.name="persisted"]',
    message:
      'Only the readers in tests/golden/support/db/ brand a row as persisted; call one of them instead.',
  },
];
// A scheme switch waits for the colour transitions it starts (lib/testing/scheme.ts): read at once, a colour
// stands between the two schemes, so a capture freezes a wrong frame and the drift check reports a stray colour.
// Every emulateMedia call is refused, not only an inline colorScheme key: a variable, a spread or a quoted key
// would pass that. lib/testing/scheme.ts owns the one call (lib/conventions/scheme-switch-lint.test.mjs).
const schemeMessage =
  'Switch the colour scheme with switchScheme (lib/testing/scheme.ts): it waits until the colour transitions have settled.';
const schemeSelectors = [
  { selector: 'CallExpression[callee.property.name="emulateMedia"]', message: schemeMessage },
  { selector: 'CallExpression[callee.property.value="emulateMedia"]', message: schemeMessage },
];
// A script tag loaded from a file path sends every byte of the file through the browser protocol as one
// string: the contract bundle took seconds a test that way. loadContractBundle (tests/ui-contracts/open-fixture.ts)
// serves it as a script instead; every addScriptTag with a path is refused (lib/conventions/contract-bundle-lint.test.mjs).
const scriptPathMessage =
  'Load the contract bundle with loadContractBundle (tests/ui-contracts/open-fixture.ts): a script path sends the whole file through the protocol on every load.';
const scriptPathSelectors = [
  {
    selector:
      'CallExpression[callee.property.name="addScriptTag"] > ObjectExpression > Property[key.name="path"]',
    message: scriptPathMessage,
  },
  {
    selector:
      'CallExpression[callee.property.name="addScriptTag"] > ObjectExpression > Property[key.value="path"]',
    message: scriptPathMessage,
  },
];
const testSelectors = [
  ...alwaysOnSelectors,
  ...prodRefSelectors,
  ...testBusySelectors,
  ...persistedCastSelectors,
  ...persistedImportSelectors,
  ...schemeSelectors,
  ...scriptPathSelectors,
];

// Spec-lint set (docs/technical/testing.md). Spec files compose named steps
// and semantically scoped locators; the banned patterns below are the
// recurring flake classes of past browser failures. The full Playwright API stays
// available to the shared support modules (tests/golden/support/**), which own
// the bounded, documented exceptions. Waits, timeouts, retries and skips are
// the test-hygiene rules (eslint-rules/test-hygiene-rules.mjs).
const specSelectors = [
  {
    selector:
      'ExpressionStatement:has(CallExpression[callee.property.name="click"] CallExpression[callee.property.name="getByRole"][arguments.0.value="option"]) + ExpressionStatement > AwaitExpression > CallExpression:matches([callee.property.name="press"], [callee.name="pressKey"]) > Literal[value=/^(Enter|Space|ArrowDown)$/]',
    message:
      'A closed select hands the focus back to its trigger a tick later, so this key can open the list again. First expect the trigger toBeFocused().',
  },
  {
    selector: 'CallExpression[callee.property.name=/^(setOffline|routeWebSocket)$/]',
    message:
      'A session that must keep outdated state is frozen with freezeLiveUpdates (tests/golden/support/live.ts) before it opens the page, so a live update cannot dissolve the premise within milliseconds (testing.md, "Spec checklist").',
  },
  {
    selector: 'CallExpression[callee.property.name="first"][arguments.length=0]',
    message:
      'Positional locators (.first/.last/.nth) break when the full serial run adds rows a focused run never sees (testing.md: scope locators semantically). Tighten the locator (exact name, owning row/section) or assert order explicitly with toHaveText([...]); a genuinely positional need belongs in a documented support helper.',
  },
  {
    selector: 'CallExpression[callee.property.name="last"][arguments.length=0]',
    message:
      'Positional locators (.first/.last/.nth) break when the full serial run adds rows a focused run never sees (testing.md: scope locators semantically). Tighten the locator (exact name, owning row/section) or assert order explicitly with toHaveText([...]); a genuinely positional need belongs in a documented support helper.',
  },
  {
    selector: 'CallExpression[callee.property.name="nth"]',
    message:
      'Positional locators (.first/.last/.nth) break when the full serial run adds rows a focused run never sees (testing.md: scope locators semantically). Tighten the locator (exact name, owning row/section) or assert order explicitly with toHaveText([...]); a genuinely positional need belongs in a documented support helper.',
  },
  {
    selector: 'Literal[value=/werkflow-golden\\.test|Golden Test SHK|Fremde Firma/]',
    message:
      'Golden cleanup markers are minted only by tests/golden/support/seed.ts (goldenTestEmail / goldenTestOrganizationName) so every cleanable identity matches the leftover sweep by construction.',
  },
  {
    selector: 'TemplateElement[value.raw=/werkflow-golden\\.test|Golden Test SHK|Fremde Firma/]',
    message:
      'Golden cleanup markers are minted only by tests/golden/support/seed.ts (goldenTestEmail / goldenTestOrganizationName) so every cleanable identity matches the leftover sweep by construction.',
  },
];

// No silent failures (feedback canon): a rejection that a callback turns into
// nothing, `undefined` or `{}` disappears, and the surface then shows an empty
// or stale state as if it were the truth. `.catch(() => null)` is the one
// sanctioned shape, as the initializer of a variable whose null the next lines
// handle. Best-effort storage cleanup goes through discardStorageObjects
// (lib/storage/r2.ts), which logs; every other deliberate swallow carries an
// inline disable with its reason.
const CATCH_CALL = 'CallExpression[callee.property.name="catch"]';
const swallowedMessage =
  'A .catch() that returns nothing, undefined or {} swallows the failure. Report it (banner, error state, typed failure result) or log it; use `const result = await call().catch(() => null)` and handle the null. Genuine best-effort cleanup: discardStorageObjects, or an inline disable that states why the failure may vanish.';
const nullCatchMessage =
  '`.catch(() => null)` is allowed only as the initializer of a variable (`const result = await call().catch(() => null)`) whose null is handled next. Anywhere else the failure vanishes.';
const swallowedRejectionSelectors = [
  {
    selector: `${CATCH_CALL} > :function[body.type="BlockStatement"][body.body.length=0]`,
    message: swallowedMessage,
  },
  {
    selector: `${CATCH_CALL} > :function > BlockStatement > ReturnStatement[argument=null]:first-child:last-child`,
    message: swallowedMessage,
  },
  { selector: `${CATCH_CALL} > :function > Identifier[name="undefined"]`, message: swallowedMessage },
  { selector: `${CATCH_CALL} > :function > UnaryExpression[operator="void"]`, message: swallowedMessage },
  {
    selector: `${CATCH_CALL} > :function > ObjectExpression[properties.length=0]`,
    message: swallowedMessage,
  },
  {
    selector: `:not(VariableDeclarator, AwaitExpression) > ${CATCH_CALL} > :function > Literal[raw="null"]`,
    message: nullCatchMessage,
  },
  {
    selector: `:not(VariableDeclarator) > AwaitExpression > ${CATCH_CALL} > :function > Literal[raw="null"]`,
    message: nullCatchMessage,
  },
];

// A double cast through `unknown` (`value as unknown as T`) asserts a shape
// the compiler has proven wrong. Parse at the boundary or narrow instead. Test doubles under lib/ keep it.
const doubleCastSelectors = [
  {
    selector: 'TSAsExpression > TSAsExpression[typeAnnotation.type="TSUnknownKeyword"]',
    message:
      'No double cast through unknown: parse the value at its boundary, narrow it with a guard, or fix the declared type (typescript-best-practices skill: no `as` casts).',
  },
];

const productFiles = [
  'app/**/*.{ts,tsx}',
  'components/**/*.{ts,tsx}',
  'hooks/**/*.{ts,tsx}',
  'lib/**/*.{ts,tsx}',
  'packages/**/*.{ts,tsx}',
];

const sonnerImportPath = {
  name: 'sonner',
  message:
    'Toasts are removed by the UI/UX consolidation — use the Banner primitive (components/ui/banner) per the feedback policy matrix.',
};
// Next's bootstrap owns React's DOM renderer (docs/technical/performance.md, "Never").
const reactDomClientImportPath = {
  name: 'react-dom/client',
  message:
    "Next's bootstrap owns react-dom/client: a second importer cuts React's DOM renderer out of the start-up chunk, one more script on every cold start. Render into a host a layout mounts, as components/shared/unsent-work-host.tsx does.",
};
const realtimeHookMessage =
  'Consume Realtime through useLiveView (hooks/use-live-view.ts) or useRealtimeRouterRefresh — they own debounce, generation guards, keep-last-known, dialog suspension, and catch-up (client freshness contract).';
// Layering: lib/ is the domain and data layer that components build on; a
// lib module importing a component inverts the dependency.
const libToComponentsPattern = {
  regex: '^(@/|(\\.\\./)+)components/',
  message:
    'lib/ must not import from components/: move the shared type or logic into lib/ and let the component import it (AGENTS.md 4. Code quality and maintainability).',
};
// Every Radix primitive is wrapped once in components/ui: the wrapper owns the
// refresh suspension of open layers, the pending guard, focus restoration and
// dialog-aware portaling. A direct import elsewhere skips all of them.
// WerkFlow KI reaches a model only through lib/ai/: its one model route, caps,
// switches and cost ledger (werk-flow/werkflow-planning#528, B2).
const aiSdkPattern = {
  regex: '^(ai|ai/.*|@ai-sdk/.*)$',
  message:
    'The AI SDK is imported only in lib/ai/, which owns the one model route, its caps, switches and cost ledger. Call a lib/ai/ function instead.',
};
// Model text renders through one renderer that cannot load or navigate
// anywhere outside the app (werk-flow/werkflow-planning#530, B11). The import
// ban covers static imports; lib/ui/ai-markdown-lint.test.mjs keeps every
// listed package out of package.json, and knip refuses an import of a package
// that is not listed, so a dynamic import or require cannot reach one either.
export const markdownRendererPattern = {
  regex:
    '^(react-markdown|markdown-to-jsx|marked|markdown-it|micromark|mdast-.*|remark|remark-.*|rehype|rehype-.*|unified|showdown|snarkdown|streamdown|@mdx-js/.*|dompurify|sanitize-html)(/.*)?$',
  message:
    'Model and Markdown text render only through AiMarkdown (components/shared/ai-markdown.tsx): no HTML, no images, links only to same-origin paths. Another renderer can load or open an outside address.',
};
const printEuroPattern = {
  regex: '/document-rendering/format(?:\\.[cm]?[jt]s)?$',
  importNames: ['formatEuroCents'],
  message: 'Use formatScreenEuroCents on screens to keep the euro sign with its amount.',
};
const radixPrimitivesPattern = {
  group: ['@radix-ui/*', 'radix-ui', 'radix-ui/*'],
  message:
    'Radix primitives are wrapped once in components/ui (refresh suspension, pending guard, focus restoration). Import the registry component; see the werkflow-design component registry.',
};
// Only Admin and Büro open the job edit form, and the job page rides in the field worker's
// cold start as the list's prefetch. A static import puts the form into every role's
// download (`lab.field.cold-start`); `lazyDialog` loads it on its opener's intent.
const editJobDialogPattern = {
  group: ['**/forms/edit-job-dialog'],
  allowTypeImports: true,
  message:
    'Load the job edit form on intent with lazyDialog (components/shared/lazy-dialog.tsx), so roles that cannot edit a job never download it (lab.field.cold-start).',
};
// Every WerkFlow KI tool goes through defineTool, which carries its roles,
// control level, audit kind and data classes into the registry walks
// (werk-flow/werkflow-planning#531, B2). The SDK's own tool helpers stay there.
const aiToolHelperPath = {
  name: 'ai',
  importNames: ['tool', 'dynamicTool'],
  message:
    'Define a WerkFlow KI tool with defineTool (lib/ai/tools/define-tool.ts) and list it in lib/ai/tools/registry.ts; docs/technical/security.md, "Add an agent tool".',
};
function importRestrictions({
  realtimeHooks = true,
  screen = false,
  libLayer = false,
  radixPrimitives = true,
  aiSdk = true,
  aiToolHelpers = true,
} = {}) {
  return [
    'error',
    {
      paths: [
        sonnerImportPath,
        reactDomClientImportPath,
        ...(aiToolHelpers ? [aiToolHelperPath] : []),
        ...(realtimeHooks
          ? [
              {
                name: '@/components/realtime/realtime-provider',
                importNames: ['useRealtimeEvent', 'useRealtimeSubscribe'],
                message: realtimeHookMessage,
              },
            ]
          : []),
      ],
      // The paths entry matches only the alias specifier; a relative import
      // (./realtime-provider) must carry the same ban.
      patterns: [
        ...(realtimeHooks
          ? [
              {
                group: ['**/realtime-provider'],
                importNames: ['useRealtimeEvent', 'useRealtimeSubscribe'],
                message: realtimeHookMessage,
              },
            ]
          : []),
        ...(screen ? [printEuroPattern] : []),
        ...(libLayer ? [libToComponentsPattern] : []),
        ...(radixPrimitives ? [radixPrimitivesPattern] : []),
        ...(aiSdk ? [aiSdkPattern] : []),
        markdownRendererPattern,
        editJobDialogPattern,
      ],
    },
  ];
}
// Pending state binds to the awaited server call (useServerAction) or to a
// list's live read, never to a router transition: a router-entangled pending
// flag turns a loaded table into a skeleton after the user's own refresh
// click. The transition primitive lives in components/ui/refresh-button.tsx.
// The one other exception is the document library's folder and search
// navigation: its pending flag tracks a router.push/replace, not a mutation,
// and gates the library's controls until the new route props commit (the
// router offers no other signal for a navigation's end). The organization
// switch needs no exception: its overlay reads isSwitchingOrg, and it starts
// the navigation with React's plain startTransition.
const transitionMessage =
  'useTransition is banned in product code: pending state comes from useServerAction / useBusyIds, and a route refresh spins through RefreshButton or useRouterRefresh (components/ui/refresh-button). See the feedback canon in the werkflow-design skill.';
const transitionSelectors = [
  {
    selector: 'ImportDeclaration[source.value="react"] > ImportSpecifier[imported.name="useTransition"]',
    message: transitionMessage,
  },
  {
    selector: 'CallExpression[callee.object.name="React"][callee.property.name="useTransition"]',
    message: transitionMessage,
  },
];
const transitionExemptFiles = [
  'components/ui/refresh-button.tsx',
  'components/dokumente/document-library-content.tsx',
];

// Injected inline scripts: the script policy still allows 'unsafe-inline'
// (docs/technical/security.md, "Known residual exposure"), so the code must
// not create a raw HTML or code sink. React escapes every rendered value; these
// are the ways around it. No product file uses one.
const htmlSinkSelectors = [
  {
    selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
    message: 'No raw HTML: render values as React children, which escapes them (security.md, Browser).',
  },
  {
    selector: 'AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]',
    message: 'No innerHTML or outerHTML assignment: it parses the value as HTML (security.md, Browser).',
  },
  {
    selector: 'CallExpression[callee.object.name="document"][callee.property.name=/^(write|writeln)$/]',
    message: 'No document.write: it parses the value as HTML (security.md, Browser).',
  },
  {
    selector: 'CallExpression[callee.property.name="insertAdjacentHTML"]',
    message: 'No insertAdjacentHTML: it parses the value as HTML (security.md, Browser).',
  },
  {
    selector:
      'CallExpression[callee.name="eval"], NewExpression[callee.name="Function"], CallExpression[callee.name="Function"]',
    message:
      "No eval or Function constructor: the script policy has no 'unsafe-eval' (security.md, Browser).",
  },
];

// The phone app (apps/mobile) takes every colour from packages/design-tokens and lets the reader's
// text size through. uniwind reads a colour class under any prefix (`accent-…`), so the palette ban
// names the hue and the step only. Tailwind 4.3, which only the phone app installs, adds four hues.
const phoneColorMessage =
  'A colour of the phone app is a role of packages/design-tokens/tokens.css: a class (`bg-card`, `text-foreground`), or useRoleColor (apps/mobile/src/role-color.ts) for a native part that takes no class.';
const phoneTextSizeMessage =
  'Text follows the size the reader set on the phone: drop allowFontScaling, and cap a tight place at maxFontSizeMultiplier={1.5} or more, as a number.';
/** A text prop as a JSX attribute, and as a key of props that a component spreads. */
const phoneTextPropSelectors = ([prop, allowed]) => [
  {
    selector: `JSXAttribute[name.name="${prop}"] > JSXExpressionContainer:not(:has(> Literal${allowed}))`,
    message: phoneTextSizeMessage,
  },
  {
    selector: `ObjectExpression > Property[key.name="${prop}"]:not(:has(> Literal${allowed}))`,
    message: phoneTextSizeMessage,
  },
];
/** Off only in the symbols' home, apps/mobile/src/components/ui/icon.tsx: a symbol is a picture, not text. */
const phoneSymbolSelectors = [
  ...phoneTextPropSelectors(['allowFontScaling', '[raw="true"]']),
  ...classBanSelectors([
    String.raw`[\ue000-\uf8ff]`,
    'A symbol comes from Icon (apps/mobile/src/components/ui/icon.tsx), which alone holds the code points of the symbol font.',
  ]),
];
const phoneSelectors = [
  {
    selector:
      'JSXOpeningElement:not(:has(> JSXAttribute[name.name="collapsable"][value.expression.raw="false"])) > JSXAttribute[name.name="pointerEvents"][value.type="JSXExpressionContainer"][value.expression.type!="Literal"]',
    message:
      'Keep the native parent with collapsable={false} when pointerEvents changes. Android can still hold its children during a screen transition.',
  },
  {
    selector:
      ':matches(MemberExpression[property.name="reloadAsync"], MemberExpression[property.value="reloadAsync"], ImportSpecifier[imported.name="reloadAsync"], ExportSpecifier[local.name="reloadAsync"], ObjectPattern > Property[key.name="reloadAsync"], ObjectPattern > Property[key.value="reloadAsync"])',
    message:
      'Let Expo apply updates at the next cold start. Updates.reloadAsync can interrupt a save or recording.',
  },
  ...[
    // A whole hex value, a hex in a class, a hex inside a longer text. There, six digits without a
    // letter are a number („Auftrag #123456“) unless a length stands before them, as in a shadow.
    String.raw`^#[0-9a-fA-F]{3,8}$|-\[#|\[[a-z-]+:#|(?:^|[^\w-])#(?=\d*[a-fA-F])[0-9a-fA-F]{6}\b|px #\d{6}\b`,
    String.raw`\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(`,
    String.raw`\b[a-z]+-(${PALETTE_HUES}|taupe|mauve|olive|mist)-[0-9]`,
    // `font-black` is a weight.
    String.raw`\b(?!font-)[a-z]+-(white|black)\b`,
  ].flatMap((pattern) => classBanSelectors([pattern, phoneColorMessage])),
  {
    selector:
      ':matches(Property[key.name=/[cC]olor$/], JSXAttribute[name.name=/[cC]olor$/]) > Literal[value=/^(?!transparent$)/]',
    message: phoneColorMessage,
  },
  // 0 is React Native's "no maximum".
  ...phoneTextPropSelectors(['maxFontSizeMultiplier', ':matches([value=0], [value>=1.5])']),
];

// Every exception subtracts only its named permission from a complete scope.
// Flat-config replacement can no longer omit an unrelated newly added selector.
function productRestrictions({ jsx = false, allow = [] } = {}) {
  const allowed = new Set(allow);
  return [
    'error',
    ...[
      ...alwaysOnSelectors,
      ...prodRefSelectors,
      ...realtimeSelectors,
      ...stylingSelectors,
      ...transitionSelectors,
      ...swallowedRejectionSelectors,
      ...doubleCastSelectors,
      ...timeOfDaySelectors,
      ...htmlSinkSelectors,
      ...(jsx
        ? [
            ...shellSelectors,
            ...busySignalSelectors,
            ...registrySelectors,
            ...hoverSelectors,
            ...colorLiteralSelectors,
            ...focusRingSelectors,
            ...paletteSelectors,
            ...headingSelectors,
            ...landmarkSelectors,
            ...validationFocusSelectors,
            ...buttonSpinnerSelectors,
            ...dialogSizeSelectors,
            ...dialogFocusSelectors,
            ...textLinkSelectors,
            ...textOpacitySelectors,
            ...scrollSelectors,
            ...floatingSelectors,
            ...dateTextSelectors,
          ]
        : []),
    ].filter((restriction) => !allowed.has(restriction)),
  ];
}

// Type assertions (`value as T`, `<T>value`) are banned; `as const` stays
// allowed. eslint-rules/type-assertion-ratchet.json lists the casts the owner
// accepted as permanent, by file and count, each with its reason beside the
// cast: the rule is off for those files, and
// lib/conventions/type-assertions.test.ts fails when a listed file holds any
// other number of assertions or is gone.
const typeAssertionRatchet = JSON.parse(
  readFileSync(new URL('./eslint-rules/type-assertion-ratchet.json', import.meta.url), 'utf8'),
);
const ratchetedAssertionFiles = new Set(Object.keys(typeAssertionRatchet));
// A function matcher: the listed paths hold glob characters such as (app) and [jobId].
const isRatchetedAssertionFile = (filePath) =>
  ratchetedAssertionFiles.has(relative(import.meta.dirname, filePath).replaceAll('\\', '/'));

// A whole-page lookup in a browser test finds only what is shown
// (playwright-spec/visible-page-lookup). eslint-rules/visible-page-lookup-ratchet.json
// lists the support modules not swept yet, by file and count: the rule is off
// for them, and lib/testing/spec-support/visible-page-lookup.test.mjs fails
// when a listed file holds any other number of such lookups or is gone.
const visiblePageLookupRatchet = JSON.parse(
  readFileSync(new URL('./eslint-rules/visible-page-lookup-ratchet.json', import.meta.url), 'utf8'),
);

// The files that may start an interval (realtime/no-interval). Shrink-only:
// the rule reports a listed file that starts none.
const intervalAllowList = [
  {
    file: 'hooks/use-wall-clock-tick.ts',
    reason:
      'The one wall-clock primitive: render ticks and the business-day refresh read the clock through it, never the server.',
  },
];

// Effects that ui/no-derived-state-effect reports and that cannot change yet,
// by file and setters. Shrink-only: the rule reports an entry that no longer
// matches an effect.
const derivedStateEffectExceptions = [
  {
    file: 'components/kalender/use-entry-details-draft.ts',
    setters: [
      'setIsEditing',
      'setError',
      'setEditedClockIn',
      'setEditedClockOut',
      'setEditedBreaks',
      'setRemovedBreaks',
      'setEditedBlockDate',
    ],
    reason:
      'Calendar render behaviour is recorded: the open-keyed draft reset moves into render (a tracked previous `open`) only together with a recalibration run, because removing the effect changes the hook order.',
  },
];

// The React Compiler's rules skip a file without React code (eslint-rules/react-compiler-gate.mjs).
const nextVitalsGated = nextVitals.map((entry) => {
  const reactHooks = entry.plugins?.['react-hooks'];
  return reactHooks
    ? { ...entry, plugins: { ...entry.plugins, 'react-hooks': compileOnlyReactCode(reactHooks) } }
    : entry;
});

const eslintConfig = defineConfig([
  {
    files: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}'],
    plugins: { interaction: interactionRules },
    rules: { 'interaction/lazy-dialog-shell': 'error', 'interaction/table-cell-click': 'error' },
  },
  // `bun run lint` fails on any warning (--max-warnings 0), so a preset
  // warning is a gate failure. Next's preset reports some rules as warnings, among them
  // @next/next/no-location-assign-relative-destination, which keeps internal
  // navigation on the router; a deliberate full document load goes through
  // loadDocument (lib/navigation/document-load.ts).
  ...nextVitalsGated,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    // Playwright writes generated report/trace bundles on every golden-gate
    // run; without these ignores, lint walks thousands of generated files.
    'tests/golden/.report/**',
    'tests/golden/.results/**',
    'tests/golden/.artifacts/**',
    'tests/audit/.report/**',
    'tests/audit/.results/**',
    'tests/canary/.report/**',
    'tests/canary/.results/**',
    '.agent-logs/**',
    // What Expo generates in the phone app: route types (`bun run mobile:typecheck`) and the
    // native projects of `expo prebuild`, all git-ignored.
    'apps/mobile/.expo/**',
    'apps/mobile/expo-env.d.ts',
    'apps/mobile/android/**',
    'apps/mobile/ios/**',
  ]),
  // Everything (scripts and tests included): auth scope discipline.
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', ...alwaysOnSelectors],
      // A `\d` inside a template literal or string is just `d`, so a pattern
      // passed to `new RegExp` silently stops matching digits (the employment
      // condition form refused „35“ Wochenstunden, wave-1 A3 audit).
      'no-useless-escape': 'error',
    },
  },
  // A staging journey's requests all pass the kit's route, which adds the bypass
  // and refuses other origins (lib/testing/staging/route.ts).
  {
    files: ['scripts/staging/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...alwaysOnSelectors,
        {
          selector: "CallExpression[callee.property.name='route'][arguments.length>2]",
          message:
            "Give a route no options: their one use is `times`, and when such a route ends, Playwright also sends the held request past the kit's route.",
        },
      ],
    },
  },
  // The Deno edge functions have their own module graph and cannot import the
  // uuid validator of the contracts package; mail-delivery checks a mail
  // provider's message id, not a database id. They keep every other always-on
  // selector.
  {
    files: ['supabase/functions/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...alwaysOnSelectors.filter(({ selector }) => !selector.startsWith('Literal[regex')),
      ],
    },
  },
  // Lint suppressions name their rule and carry a `-- reason`; a directive
  // that no longer suppresses anything is an error.
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    plugins: eslintComments.recommended.plugins,
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      ...eslintComments.recommended.rules,
      '@eslint-community/eslint-comments/require-description': ['error', { ignore: [] }],
    },
  },
  // Exported functions under lib/ and packages/ declare their parameter and return types
  // (AGENTS.md, virtue 4; owner decision). React components
  // under components/ and app/ keep inferred types; the harness is excluded.
  {
    files: ['lib/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}'],
    ignores: ['lib/testing/**', '**/*.test.*'],
    rules: {
      '@typescript-eslint/explicit-module-boundary-types': 'error',
    },
  },
  // Type-aware rules (the TypeScript project service reads tsconfig.json), for
  // product code, tests and scripts alike. The Deno edge functions under
  // supabase/functions have their own module graph outside tsconfig.json.
  // - switch-exhaustiveness-check: a switch over a union names every member;
  //   a `default` does not count, so a new member fails where it is not handled.
  // - no-floating-promises: an unawaited promise loses its rejection. Bun's
  //   `mock.module` returns a promise only for an async factory, which no test uses.
  // - no-unsafe-assignment: an annotation on an `any` value asserts its type
  //   with no `as` and no check: `const detail: { entries?: TimeEntry[] } | null
  //   = event.detail` passed every check (werk-flow/werkflow-planning#221).
  //   Parse or narrow the value instead.
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['supabase/functions/**'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        // No rule reads JSDoc from TypeScript's tree, and in a .ts file it changes no type. A
        // JavaScript file, whose JSDoc does, keeps it. Each lint part parses 2 s less.
        jsDocParsingMode: 'type-info',
      },
    },
    plugins: { quality: qualityRules },
    rules: {
      'quality/no-typescript-hashbang': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        {
          allowDefaultCaseForExhaustiveSwitch: true,
          considerDefaultExhaustiveForUnions: false,
          requireDefaultForNonUnion: false,
        },
      ],
      '@typescript-eslint/no-floating-promises': [
        'error',
        { allowForKnownSafeCalls: [{ from: 'package', package: 'bun:test', name: 'module' }] },
      ],
      '@typescript-eslint/no-unsafe-assignment': 'error',
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
    },
  },
  {
    files: [isRatchetedAssertionFile],
    rules: { '@typescript-eslint/consistent-type-assertions': 'off' },
  },
  // Size limits (eslint-rules/size-caps.mjs): modules stay under 800 raw
  // lines, component and route files under 500, functions under 80 lines
  // without blanks and comments (quality/function-size). Only the generated
  // database types are exempt; lib/conventions/module-caps.test.ts refuses a
  // directive that disables a size rule.
  {
    files: productFiles,
    ignores: ['packages/database-types/database.types.ts'],
    rules: {
      'max-lines': ['error', { max: MODULE_LINE_LIMIT, skipBlankLines: false, skipComments: false }],
    },
  },
  {
    files: ['app/**/*.tsx', 'components/**/*.tsx'],
    rules: {
      'max-lines': ['error', { max: COMPONENT_FILE_LINE_LIMIT, skipBlankLines: false, skipComments: false }],
    },
  },
  {
    files: productFiles,
    ignores: ['**/*.test.*'],
    plugins: { quality: qualityRules },
    rules: {
      'quality/function-size': ['error', { max: FUNCTION_LINE_LIMIT }],
    },
  },
  {
    files: ['app/**/*.{ts,tsx,js,mjs}', 'lib/**/*.{ts,tsx,js,mjs}', 'components/**/*.{ts,tsx,js,mjs}'],
    ignores: [
      '**/*.test.{ts,tsx,mjs}',
      // rules:en16931 runs this compiler in Bun to prepare assets, never in the app bundle.
      'lib/invoicing/rules/compile.ts',
    ],
    plugins: { quality: qualityRules },
    rules: { 'quality/no-import-meta-file-read': 'error' },
  },
  // Narrow instead of asserting: `!` hides the missing-value branch the strict
  // index and optional flags exist to surface (typescript-best-practices
  // skill). Every TypeScript file: product code, tests, scripts and hooks.
  // The ESLint rule modules under eslint-rules/ are JavaScript, where `!` cannot be written.
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'error',
    },
  },
  // Tests: auth scope + prod-ref quarantine (scripts stay exempt from the
  // prod-ref rule for the deliberate one-way auth-config sync).
  {
    files: ['tests/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', ...testSelectors],
    },
  },
  // The db readers brand what they read; shared.ts holds the one constructor.
  {
    files: ['tests/golden/support/db/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...testSelectors.filter((restriction) => !persistedImportSelectors.includes(restriction)),
      ],
    },
  },
  {
    files: ['tests/golden/support/db/shared.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...testSelectors.filter(
          (restriction) =>
            !persistedImportSelectors.includes(restriction) && !persistedCastSelectors.includes(restriction),
        ),
      ],
    },
  },
  // Spec files additionally carry the spec-lint set; the shared support
  // modules keep the full Playwright API for bounded, documented exceptions.
  {
    files: ['tests/**/*.spec.ts'],
    plugins: { 'playwright-spec': playwrightSpecRules },
    rules: {
      'playwright-spec/no-unscoped-page-selectors': 'error',
      'playwright-spec/no-visible-text-zero-count': 'error',
      'playwright-spec/no-one-shot-count-comparison': 'error',
      'no-restricted-syntax': ['error', ...testSelectors, ...specSelectors],
    },
  },
  // Locator ownership (docs/technical/testing.md): a browser spec passes data,
  // and its area module under tests/golden/support/steps/ owns the copy, the
  // structure hooks and the key presses. The performance specs follow the
  // rules too. A test that records a measured scenario is a measurement-digest
  // input (lib/testing/measured-test-source.ts) and keeps its bytes until a
  // recalibration, so each such test that breaks a rule sits inside an
  // eslint-disable block that names its scenarios and the rules it breaks
  // (enforcement-ladder backlog, "Locators of the performance specs").
  {
    files: ['tests/golden/*.spec.ts', 'tests/audit/**/*.spec.ts', 'tests/canary/**/*.spec.ts'],
    rules: {
      'playwright-spec/no-copy-in-spec-locator': 'error',
      'playwright-spec/no-locator-function-in-spec': 'error',
      'playwright-spec/no-structural-locator': 'error',
      'playwright-spec/no-raw-key-press': 'error',
      'playwright-spec/no-transport-internals': 'error',
      'playwright-spec/no-scoped-has-locator': 'error',
      'playwright-spec/no-retried-action': 'error',
    },
  },
  // Support modules own locators, so they may use ancestors, but never a CSS
  // class; key presses go through the interaction module. The measurement
  // digest inputs keep their bytes (see above).
  {
    files: ['tests/golden/support/**/*.ts', 'tests/audit/support/**/*.ts', 'tests/canary/support/**/*.ts'],
    ignores: [...MEASUREMENT_DIGEST_SUPPORT_FILES, 'tests/golden/support/steps/interaction.ts'],
    plugins: { 'playwright-spec': playwrightSpecRules },
    rules: {
      'playwright-spec/no-structural-locator': ['error', { classesOnly: true }],
      'playwright-spec/no-raw-key-press': 'error',
      'playwright-spec/no-transport-internals': 'error',
      'playwright-spec/no-scoped-has-locator': 'error',
      'playwright-spec/no-one-shot-count-comparison': 'error',
    },
  },
  // Hidden copies (docs/technical/integrated-test-state.md, "Keep the page
  // stable during a step"): the specs and support modules that load the app
  // look up on the whole page only what is shown. The contract specs mount a
  // client bundle on a static page, which holds no copy.
  {
    files: ['tests/golden/**/*.ts', 'tests/audit/**/*.ts', 'tests/canary/**/*.ts'],
    ignores: Object.keys(visiblePageLookupRatchet),
    plugins: { 'playwright-spec': playwrightSpecRules },
    rules: {
      'playwright-spec/visible-page-lookup': 'error',
    },
  },
  // Streamed copies after a load (docs/technical/integrated-test-state.md):
  // every goto and reload of a page a browser test drives waits for React's
  // reveal. The fixtures install it on their pages; a page opened by hand goes
  // through openPage. The measured pages stay as their references measured
  // them: the performance sessions and the two measured openings of P1-11.
  {
    files: ['tests/golden/**/*.ts', 'tests/audit/**/*.ts', 'tests/canary/**/*.ts'],
    ignores: [
      'tests/golden/support/streamed-content.ts',
      'tests/golden/support/sessions.ts',
      'tests/audit/support/performance-steps.ts',
      'tests/audit/performance/planning-benchmark.spec.ts',
      'tests/golden/p1-11.spec.ts',
    ],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          property: 'newPage',
          message:
            'Open the page through openPage (tests/golden/support/streamed-content.ts): its goto and reload then wait for React to reveal the content it streamed.',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/support/sessions', './sessions'],
              importNames: ['createRolePage'],
              message:
                'Take a role page from the fixtures (adminPage, bueroPage, employeePage, outsiderPage, rolePage) or open it through openRolePage (tests/golden/support/streamed-content.ts): their goto and reload wait for React to reveal the content it streamed.',
            },
          ],
        },
      ],
    },
  },
  // Failures in support modules (docs/technical/testing.md): no `.catch` or
  // `catch` turns a failure into a constant. A timed-out wait branches through
  // settledBeforeTimeout, and a genuine best effort names its reason in a
  // `// best-effort: <reason>` comment. Unlike the block above, this one also
  // covers the interaction module and the measurement and lab digest inputs.
  {
    files: ['tests/golden/support/**/*.ts', 'tests/audit/support/**/*.ts', 'tests/canary/support/**/*.ts'],
    plugins: { 'playwright-spec': playwrightSpecRules },
    rules: {
      'playwright-spec/no-swallowed-failure': 'error',
    },
  },
  // Waits (docs/technical/testing.md): every spec and support module waits at
  // most the configured expect timeout, or names its slow operation in
  // tests/golden/support/timeouts.ts. The Playwright configs set the defaults
  // themselves. The measurement-digest inputs keep their bytes (see above); a
  // measured test that keeps a longer wait disables the rule for that line
  // with the scenario it measures.
  {
    files: ['tests/**/*.ts'],
    ignores: [
      ...MEASUREMENT_DIGEST_SUPPORT_FILES,
      ...LAB_DIGEST_SUPPORT_FILES,
      'tests/**/playwright.config.ts',
    ],
    plugins: { 'playwright-spec': playwrightSpecRules },
    rules: {
      'playwright-spec/bounded-timeout': 'error',
    },
  },
  // Both explicit removal and a route's last use must keep interception on.
  {
    files: ['tests/**/*.ts'],
    ignores: [
      // A measurement-digest input: its bytes are part of every reviewed
      // performance reference, so its removal changes only with a recalibration.
      'tests/audit/support/performance-steps.ts',
    ],
    plugins: { 'playwright-spec': playwrightSpecRules },
    rules: {
      'playwright-spec/no-direct-unroute': 'error',
    },
  },
  // Test hygiene (docs/technical/testing.md, Never): every unit test,
  // component contract and browser spec waits on a fact instead of the clock,
  // holds no duration below a fixed number, runs once under its runner's shared
  // timeout, and is skipped only under a quarantine comment that names its
  // planning issue. Clock reads need a pin in their execution scope.
  {
    files: [
      'lib/**/*.test.{ts,tsx,mjs}',
      'packages/**/*.test.{ts,tsx,mjs}',
      'tests/**/*.spec.ts',
      'tests/**/support/**/*.ts',
    ],
    plugins: { 'test-hygiene': testHygieneRules },
    rules: {
      'test-hygiene/no-wall-clock-wait': 'error',
      'test-hygiene/no-polling-loop': 'error',
      'test-hygiene/no-per-test-timeout': 'error',
      'test-hygiene/no-retries': 'error',
      'test-hygiene/no-excluded-test': 'error',
      'test-hygiene/no-fixed-time-limit': 'error',
    },
  },
  {
    files: ['**/*.test.{ts,tsx,mjs}', 'tests/**/*.spec.ts', 'lib/testing/fixtures/**/*.ts'],
    plugins: { 'test-hygiene': testHygieneRules },
    rules: {
      'test-hygiene/no-unpinned-clock': 'error',
    },
  },
  {
    files: [
      'scripts/**/*.{ts,tsx,js,mjs,cjs}',
      'lib/testing/**/*.{ts,tsx,js,mjs,cjs}',
      '.claude/hooks/**/*.{ts,tsx,js,mjs,cjs}',
    ],
    plugins: { tooling: toolingCatchRules },
    rules: { 'tooling/no-fail-open-catch': 'error' },
  },
  // The runners and their configs set no retry and pass no repeat flag.
  {
    files: [
      'playwright*.config.ts',
      'tests/**/playwright.config.ts',
      'scripts/**/*.ts',
      'lib/testing/**/*.ts',
    ],
    ignores: ['**/*.test.*'],
    plugins: { 'test-hygiene': testHygieneRules },
    rules: {
      'test-hygiene/no-retries': ['error', { flags: true }],
    },
  },
  {
    files: ['app/api/field-sync/**/*.{ts,tsx,js,mjs}'],
    plugins: { 'field-sync': fieldSyncRules },
    rules: { 'field-sync/core-only': 'error' },
  },
  // Product code: auth + prod-ref + Realtime ownership + styling canon. The
  // console ban below covers product logging; no-console keeps console.log
  // out of the tests and the harness, which that ban exempts.
  {
    files: productFiles,
    rules: {
      'no-console': ['error', { allow: ['warn', 'error', 'info'] }],
      'no-restricted-syntax': productRestrictions(),
      'no-restricted-imports': importRestrictions({ realtimeHooks: false }),
    },
  },
  // The one home of the permissive uuid validator spells its pattern and uses zod's primitives.
  {
    files: ['packages/contracts/src/uuid.ts'],
    rules: {
      'no-restricted-syntax': productRestrictions({ allow: uuidSelectors }),
    },
  },
  // Logs without personal data (AGENTS.md "3. Security"). A provider or
  // Postgres error object carries messages, details and request data that can
  // quote row values or email addresses. Product code logs only through
  // lib/logging.ts, which writes the name, code and status of a failure; a
  // component shows a failure instead of logging it.
  {
    files: [...productFiles, 'proxy.ts'],
    ignores: ['**/*.test.*', 'lib/testing/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'console',
          message: 'Log through logError from lib/logging.ts: a raw error object can carry personal data.',
        },
      ],
    },
  },
  // A catch that only logs or drops the failure hides it from the user and
  // the caller; a genuine best effort says so with `// best-effort: <reason>`.
  {
    files: [...productFiles, 'proxy.ts'],
    ignores: ['**/*.test.*', 'lib/testing/**'],
    plugins: { quality: qualityRules },
    rules: {
      'quality/no-silent-catch': 'error',
    },
  },
  // Test doubles under lib/ may build partial fixtures through a double cast,
  // and pin the zone or rebuild a replaced formatter as a reference value.
  {
    files: ['lib/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': productRestrictions({ allow: [...doubleCastSelectors, ...timeOfDaySelectors] }),
    },
  },
  // Focus class constants and JSX share the guard; only the registry owns indicators.
  {
    files: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'hooks/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}'],
    ignores: ['components/ui/**', '**/*.test.{ts,tsx}', 'lib/testing/**'],
    plugins: { ui: uiRules },
    rules: { 'ui/no-pointer-focus-ring': 'error' },
  },
  // A registry Button takes its height from its size (eslint-rules/button-height-rules.mjs).
  {
    files: ['app/**/*.tsx', 'components/**/*.tsx'],
    ignores: ['components/ui/button.tsx', 'components/ui/button-skeleton.tsx'],
    plugins: { ui: uiRules },
    rules: { 'ui/button-size-owns-height': 'error' },
  },
  // German count labels also live in shared formatters.
  {
    files: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'lib/testing/**'],
    plugins: { ui: uiRules },
    rules: { 'ui/no-placeholder-plural': 'error' },
  },
  // Hover and selection are two tokens, registry included.
  {
    files: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'hooks/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'lib/testing/**'],
    plugins: { ui: uiRules },
    rules: { 'ui/hover-apart-from-selected': 'error' },
  },
  // Product JSX outside the registry itself additionally carries the registry
  // bans (the ui/ primitives legitimately implement what others must not).
  // The class-string modules beside the components (`status-classes.ts`, the
  // form hooks) carry the same set: a palette class or a hand-rolled focus in
  // a .ts module reaches the screen like one in a .tsx file.
  {
    files: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}'],
    ignores: ['components/ui/**', 'components/shared/page-shell.tsx'],
    plugins: { ui: uiRules },
    rules: {
      'ui/no-raw-code-fallback': 'error',
      'ui/label-in-spaced-container': 'error',
      'ui/no-lucide-stroke-width': 'error',
      'ui/submit-disabled-only-while-pending': 'error',
      'ui/action-disabled-only-while-pending': 'error',
      'ui/icon-button-needs-name': 'error',
      'ui/table-numeric-column': 'error',
      'ui/typed-input-kind': 'error',
      'ui/no-raw-controls': 'error',
      'ui/no-block-in-paragraph': 'error',
      'ui/empty-list-says-why': 'error',
      'ui/dialog-pending-while-waiting': 'error',
      'ui/alert-dialog-footer-actions': 'error',
      'ui/confirm-action-stays-open': 'error',
      'no-restricted-syntax': productRestrictions({ jsx: true }),
    },
  },
  {
    files: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}'],
    plugins: { ui: uiRules },
    rules: {
      'ui/no-hand-built-status-pill': 'error',
      'ui/no-dark-color-classes': 'error',
      'ui/no-hand-built-box': 'error',
      'ui/no-raw-heading-classes': 'error',
      'ui/pattern-parts-only': 'error',
      'ui/no-nested-card': 'error',
    },
  },
  // Accessibility of the rendered markup, registry included (the primitives
  // render it): jsx-a11y's recommended set as errors. Rules only: Next's
  // preset already registers the plugin under `jsx-a11y`, and this block
  // replaces the preset's six warnings. Every option stays strict; the two
  // options below make a rule check more, never less:
  // - alt-text: Next's `Image` is an image too (kept from Next's preset).
  // - label-has-associated-control: `Checkbox` is a control, so
  //   `<label><Checkbox />Text</label>` counts as an associated label.
  // Where axe is stricter, axe wins: a scrollable region must be focusable
  // (scrollable-region-focusable), so such a region keeps `tabIndex={0}` with
  // a reasoned disable of jsx-a11y/no-noninteractive-tabindex.
  {
    files: ['app/**/*.tsx', 'components/**/*.tsx'],
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      'jsx-a11y/alt-text': ['error', { img: ['Image'] }],
      'jsx-a11y/label-has-associated-control': ['error', { controlComponents: ['Checkbox'] }],
    },
  },
  // Client state in components and hooks, registry included: a pending flag
  // is reset on the failure path too, a page-wide key listener skips a key
  // that a dialog, menu or drag already consumed, no effect only copies props
  // or state into state, and a save's answer keeps the edits made meanwhile.
  {
    files: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'hooks/**/*.{ts,tsx}'],
    plugins: { ui: uiRules },
    rules: {
      'ui/pending-reset-on-failure': 'error',
      'ui/global-key-handler-respects-consumed': 'error',
      'ui/no-derived-state-effect': ['error', { exceptions: derivedStateEffectExceptions }],
      'ui/save-answer-keeps-newer-edits': 'error',
    },
  },
  // The page title's one home. A screen
  // outside the app shell takes its title from StandaloneTitle
  // (components/shared/standalone-screen.tsx, below): five title styles had
  // drifted apart there (UI audit of 2026-10-15).
  {
    files: ['components/shared/page-header.tsx'],
    rules: {
      'no-restricted-syntax': productRestrictions({ jsx: true, allow: headingSelectors }),
    },
  },
  // The named router-transition homes keep every other product rule. The
  // refresh primitive sits under components/ui (product set only); the two
  // product files carry the full JSX set minus the transition ban.
  {
    files: ['components/ui/refresh-button.tsx'],
    rules: {
      'no-restricted-syntax': productRestrictions({ allow: transitionSelectors }),
    },
  },
  {
    files: ['components/ui/figure.ts'],
    rules: {
      'no-restricted-syntax': productRestrictions({ allow: fontRoleSelectors }),
    },
  },
  {
    files: transitionExemptFiles.filter((file) => !file.startsWith('components/ui/')),
    rules: {
      'no-restricted-syntax': productRestrictions({ jsx: true, allow: transitionSelectors }),
    },
  },
  // The named floating layers keep every other product rule. The app shell
  // also owns the main landmark of every authenticated page.
  {
    files: floatingLayerFiles,
    rules: {
      'no-restricted-syntax': productRestrictions({ jsx: true, allow: floatingSelectors }),
    },
  },
  {
    files: ['components/sidebar/app-shell.tsx'],
    rules: {
      'no-restricted-syntax': productRestrictions({
        jsx: true,
        allow: [...floatingSelectors, ...landmarkSelectors],
      }),
    },
  },
  {
    files: ['components/sidebar/app-shell-skeleton.tsx'],
    rules: {
      'no-restricted-syntax': productRestrictions({ jsx: true, allow: landmarkSelectors }),
    },
  },
  // WerkFlow support's area mounts no app shell: its frame owns the main
  // landmark of every support page.
  {
    files: ['components/support/support-frame.tsx'],
    rules: {
      'no-restricted-syntax': productRestrictions({ jsx: true, allow: landmarkSelectors }),
    },
  },
  // The page-shell primitive is the one home of the column literals the
  // shellSelectors ban; it keeps every other product rule. StandaloneScreen
  // also owns the main landmark and the title of a screen outside the shell.
  {
    files: ['components/shared/page-shell.tsx', 'components/shared/section-title.tsx'],
    rules: {
      'no-restricted-syntax': productRestrictions({ jsx: true, allow: shellSelectors }),
    },
  },
  {
    files: ['components/shared/standalone-screen.tsx'],
    rules: {
      'no-restricted-syntax': productRestrictions({
        jsx: true,
        allow: [...shellSelectors, ...headingSelectors, ...landmarkSelectors],
      }),
    },
  },
  // The two date and time homes keep every other product rule.
  {
    files: dateTimeHomes,
    rules: {
      'no-restricted-syntax': productRestrictions({ allow: timeOfDaySelectors }),
    },
  },
  // No polling (realtime-and-caching.md, Never): product code starts no
  // interval except the one wall-clock primitive, and no inline disable can
  // switch the rule off.
  {
    files: productFiles,
    plugins: { realtime: realtimeRules },
    rules: {
      'realtime/no-interval': ['error', { allow: intervalAllowList }],
      '@eslint-community/eslint-comments/no-restricted-disable': ['error', 'realtime/no-interval'],
    },
  },
  // Visits of a period come from an index: no overlap filter of its own reads
  // them from the table (werk-flow/werkflow-planning#1099).
  {
    files: productFiles,
    ignores: ['**/*.test.{ts,tsx}'],
    plugins: { planning: planningRules },
    rules: { 'planning/no-visit-period-filter': 'error' },
  },
  // The provider itself owns channels, auth listeners, and catch-up.
  {
    files: ['components/realtime/realtime-provider.tsx'],
    rules: {
      'no-restricted-syntax': productRestrictions({
        jsx: true,
        allow: [channelSelector, authListenerSelector, visibilitySelector, focusSelector],
      }),
    },
  },
  // The owner's exception (decision 31, werk-flow/werkflow-planning#532): the WerkFlow KI chat joins the
  // shown thread's private Broadcast channel itself, and leaves it while the tab is hidden
  // (docs/technical/realtime-and-caching.md, "WerkFlow KI live channel").
  {
    files: ['components/ki/use-ki-live.ts'],
    rules: {
      'no-restricted-syntax': productRestrictions({
        jsx: true,
        allow: [channelSelector, visibilitySelector],
      }),
    },
  },
  // Deliberate exception: the recovery form must react to PASSWORD_RECOVERY.
  {
    files: ['app/**/reset-password-form.tsx'],
    rules: {
      'no-restricted-syntax': productRestrictions({ jsx: true, allow: [authListenerSelector] }),
    },
  },
  // Surfaces consume Realtime through the live-view family, not the raw
  // event hook: useLiveView / useRealtimeRouterRefresh own the refetch
  // discipline. The named exceptions are the two family members (they build
  // on useRealtimeSubscribe) and the one payload-consuming navigation
  // watcher (leaving a deleted project's page needs the event, not a
  // refetch).
  {
    files: productFiles,
    ignores: ['hooks/use-live-view.ts', 'hooks/use-realtime-router-refresh.ts'],
    rules: {
      'no-restricted-imports': importRestrictions(),
    },
  },
  {
    files: ['app/**/*.{ts,tsx,js,jsx,mjs,cjs}', 'components/**/*.{ts,tsx,js,jsx,mjs,cjs}'],
    rules: {
      'no-restricted-imports': importRestrictions({ screen: true }),
    },
  },
  {
    files: [
      'components/realtime/realtime-provider.tsx',
      'components/auftraege/project-detail/use-project-detail-state.ts',
    ],
    rules: {
      'no-restricted-imports': importRestrictions({ screen: true, realtimeHooks: false }),
    },
  },
  // The layering rule for lib/, composed with the full import set above
  // (flat config replaces a rule per block). The UI and convention contract
  // tests and the page-access fixtures under lib/ render or inspect components
  // on purpose.
  {
    files: ['lib/**/*.{ts,tsx}'],
    ignores: ['lib/ui/*.test.*', 'lib/conventions/*.test.*', 'lib/testing/fixtures/*-page-access.ts'],
    rules: {
      'no-restricted-imports': importRestrictions({ libLayer: true }),
    },
  },
  // The one home of the AI SDK, with the rest of the lib/ rules.
  {
    files: ['lib/ai/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': importRestrictions({ libLayer: true, aiSdk: false }),
    },
  },
  // The one module that turns a defined tool into the SDK's tool.
  {
    files: ['lib/ai/tools/define-tool.ts'],
    rules: {
      'no-restricted-imports': importRestrictions({ libLayer: true, aiSdk: false, aiToolHelpers: false }),
    },
  },
  // A workspace package reaches no app, no path out of its folder, no Next.js server module and no
  // Supabase client (eslint-rules/package-rules.mjs), and no inline disable switches that off. The
  // disable ban repeats the product block's rule, which this block replaces for packages.
  {
    files: ['packages/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    plugins: { package: packageRules, ...eslintComments.recommended.plugins },
    rules: {
      'package/boundary': 'error',
      '@eslint-community/eslint-comments/no-restricted-disable': [
        'error',
        'realtime/no-interval',
        'package/boundary',
      ],
    },
  },
  // The phone app's registry, colours and text size, with the selectors every file carries. No inline
  // disable switches the registry off (eslint-rules/phone-rules.mjs).
  {
    files: ['apps/mobile/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    plugins: { phone: phoneRules, ...eslintComments.recommended.plugins },
    rules: {
      'phone/registry-controls': 'error',
      'phone/no-platform-branch': 'error',
      'phone/state-needs-label': 'error',
      '@eslint-community/eslint-comments/no-restricted-disable': [
        'error',
        'phone/registry-controls',
        'phone/no-platform-branch',
        'phone/state-needs-label',
      ],
      'no-restricted-syntax': ['error', ...alwaysOnSelectors, ...phoneSelectors, ...phoneSymbolSelectors],
    },
  },
  {
    files: ['apps/mobile/src/components/ui/icon.tsx'],
    rules: { 'no-restricted-syntax': ['error', ...alwaysOnSelectors, ...phoneSelectors] },
  },
  // The registry wraps the Radix primitives; it keeps every other import ban.
  {
    files: ['components/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': importRestrictions({ screen: true, radixPrimitives: false }),
    },
  },
]);

export default eslintConfig;
