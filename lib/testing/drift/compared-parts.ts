import { SIZED_PARTS, type Measure } from './grundlagen';

/** What of a part is compared, and how the app and a page of the design archive mark it. */
type ComparedPart = { measures: readonly Measure[]; app: string; design: string };

const slot = (part: string): string => `[data-slot="${part}"]`;
const sized = (part: keyof typeof SIZED_PARTS, design: string): ComparedPart => ({
  measures: SIZED_PARTS[part],
  app: slot(part),
  design,
});

/** The registry's dialog title: an h2 without a slot of its own. */
const DIALOG_TITLE = ':is([role="dialog"], [role="alertdialog"]) h2';

/**
 * The parts `bun run compare:screen` measures on a screen and on its design page, both with `partSizes`
 * (./grundlagen.ts).
 */
export const COMPARED_PARTS: Readonly<Record<string, ComparedPart>> = {
  title: { measures: ['font'], app: 'h1', design: 'h1' },
  // The archive draws no dialog of its own, so only the eye judges a dialog's title.
  'dialog title': { measures: ['font'], app: DIALOG_TITLE, design: DIALOG_TITLE },
  'section heading': { measures: ['font'], app: `h2:not(${DIALOG_TITLE})`, design: 'h2' },
  button: sized('button', '.btn'),
  badge: sized('badge', '.pill'),
  marker: sized('marker', '.mk'),
  'marker-disc': sized('marker-disc', '.mk-disc'),
  'kind-icon': sized('kind-icon', '.sym:not(.skel)'),
  'live-dot': sized('live-dot', '.live'),
  checkbox: sized('checkbox', '.cb'),
  input: sized('input', '.search, .field'),
  'tabs-list': { measures: ['height'], app: slot('tabs-list'), design: '.tabs' },
  'tabs-trigger': { measures: ['height', 'font'], app: slot('tabs-trigger'), design: '.tab' },
  avatar: { measures: ['box'], app: slot('avatar'), design: '.av' },
};
