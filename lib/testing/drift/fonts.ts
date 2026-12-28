import type { CDPSession, Page } from '@playwright/test';
import type { DriftFinding } from './grundlagen';

// The fonts a rendered screen draws (#848, "No drift"): every visible text in the scope root is set in one of
// the app's families, at a weight its file holds, and the browser drew it with that file and nothing else.
// `document.fonts` can call a font loaded while the page keeps its stand-in (`font-display: optional`), so
// the proof is the font the browser names for each text (CSS.getPlatformFontsForNode). Chromium only.

/** Each family app/layout.tsx wires (next/font names it after its constant): its file's own name and weights. */
export const APP_FONTS = {
  textFont: { file: 'WerkFlow Text', weights: [400, 700] },
  headingFont: { file: 'WerkFlow Heading', weights: [600, 600] },
  figureFont: { file: 'WerkFlow Heading', weights: [600, 600] },
} as const satisfies Record<string, { file: string; weights: readonly [number, number] }>;

/** What a capture records: `document.fonts.check` per family and weight, and what each family was drawn with. */
export type FontEvidence = {
  loaded: Record<string, boolean>;
  /** The fonts the browser drew each family's texts with, across the scope's texts. */
  drawn: Record<string, string[]>;
  texts: number;
};

/**
 * The mark on each text the browser is asked about while a check runs: `own` for an element's own text,
 * `field` for the value, placeholder or choice a form field draws in its shadow tree.
 */
const MARK = 'data-drift-font';

/** A checked text: its family, and where it stands. */
type Marked = { family: string; text: string };

/** Runs in the page: marks each visible text of the scope root, in document order, and finds those outside the app's fonts. */
function markTexts({
  root: mark,
  fonts,
  attribute,
}: {
  root: string;
  fonts: typeof APP_FONTS;
  attribute: string;
}) {
  const root = document.querySelector(mark);
  const marked: Marked[] = [];
  const problems: string[] = [];
  const shown = { opacityProperty: true, visibilityProperty: true };
  const names = Object.keys(fonts);
  // Any visible character, a lone dash for a missing value too.
  const drawn = /\S/u;
  // Fields that draw no text of their own.
  const textless = ['checkbox', 'radio', 'range', 'color', 'file', 'hidden', 'image'];
  /** What a form field draws, and whether it is the placeholder; undefined for any other element. */
  const fieldText = (element: Element): { text: string; placeholder: boolean } | undefined => {
    if (element instanceof HTMLSelectElement)
      return { text: element.selectedOptions[0]?.text ?? '', placeholder: false };
    const typed =
      element instanceof HTMLTextAreaElement ||
      (element instanceof HTMLInputElement && !textless.includes(element.type));
    if (!typed) return undefined;
    if (!element.value) return { text: element.placeholder, placeholder: true };
    // A password draws only its mask, never its letters.
    return element instanceof HTMLInputElement && element.type === 'password'
      ? { text: '', placeholder: false }
      : { text: element.value, placeholder: false };
  };
  for (const element of root ? [root, ...root.querySelectorAll('*')] : []) {
    const field = fieldText(element);
    const own = field
      ? drawn.test(field.text)
      : [...element.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && drawn.test(node.nodeValue ?? ''),
        );
    if (!own || element.closest('svg') || !element.checkVisibility(shown)) continue;
    const style = field?.placeholder ? getComputedStyle(element, '::placeholder') : getComputedStyle(element);
    const family = style.fontFamily.split(',')[0]?.replace(/["']/g, '').trim() ?? '';
    const weight = Number(style.fontWeight);
    const font = Object.entries(fonts).find(([name]) => name === family)?.[1];
    // Named by its tag, part and region, never by its words, so equal breaches read the same.
    const slot = element.closest('[data-slot]')?.getAttribute('data-slot');
    const region = element.closest('[data-pattern-region]')?.getAttribute('data-pattern-region');
    const kind = field?.placeholder ? ' placeholder' : '';
    const text = `a ${element.tagName.toLowerCase()}${kind}${slot ? ` of ${slot}` : ''} in ${region ?? 'the scope'}`;
    if (!font) problems.push(`${text} is set in ${family}, not in ${names.join(', ')}`);
    else if (weight < font.weights[0] || weight > font.weights[1])
      problems.push(`${text} asks ${family} for weight ${weight}, which its file does not hold`);
    else {
      element.setAttribute(attribute, field ? 'field' : 'own');
      marked.push({ family, text });
    }
  }
  const loaded = Object.fromEntries(
    Object.entries(fonts).flatMap(([family, { weights }]) =>
      [...new Set(weights)].map((weight) => [
        `${weight} ${family}`,
        document.fonts.check(`${weight} 16px '${family}'`),
      ]),
    ),
  );
  return { found: root !== null, marked, problems, loaded };
}

function unmarkTexts(attribute: string): void {
  for (const element of document.querySelectorAll(`[${attribute}]`)) element.removeAttribute(attribute);
}

/** The parts of a DevTools DOM node the check reads. */
type DomNode = {
  nodeType: number;
  nodeValue: string;
  backendNodeId: number;
  children?: DomNode[];
  shadowRoots?: DomNode[];
};

/** The DOM's node type of a text node. */
const TEXT_NODE = 3;

/** The text nodes a marked element draws: its own children, or for a field every text in its shadow tree. */
function drawnTexts(node: DomNode, field: boolean): DomNode[] {
  const drawnText = (child: DomNode): boolean => child.nodeType === TEXT_NODE && /\S/u.test(child.nodeValue);
  if (!field) return (node.children ?? []).filter(drawnText);
  const all = (at: DomNode): DomNode[] => [
    ...(drawnText(at) ? [at] : []),
    ...[...(at.shadowRoots ?? []), ...(at.children ?? [])].flatMap(all),
  ];
  return all(node);
}

/** The fonts one marked element's own texts are drawn with. */
async function drawnFontsOf(cdp: CDPSession, nodeId: number): Promise<string[]> {
  const { attributes } = await cdp.send('DOM.getAttributes', { nodeId });
  const field = attributes[attributes.indexOf(MARK) + 1] === 'field';
  const { node } = await cdp.send('DOM.describeNode', { nodeId, depth: field ? -1 : 1, pierce: field });
  const { nodeIds: textIds } = await cdp.send('DOM.pushNodesByBackendIdsToFrontend', {
    backendNodeIds: drawnTexts(node, field).map((text) => text.backendNodeId),
  });
  const answers = await Promise.all(
    textIds.map((textId) => cdp.send('CSS.getPlatformFontsForNode', { nodeId: textId })),
  );
  return [...new Set(answers.flatMap(({ fonts }) => fonts.map((font) => font.familyName)))].toSorted();
}

/**
 * The fonts the browser drew each marked text with, in document order, as the marks were set. The browser is
 * asked for each text node, because asked for an element it also names the fonts of the element's descendants.
 * A text node the browser does not draw, such as a textarea's own text beside its shadow copy, names none.
 * The questions go out together: a long list has 500 texts, and asked in turn they outlast the test.
 */
async function drawnFonts(cdp: CDPSession): Promise<string[][]> {
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: `[${MARK}]` });
  return Promise.all(nodeIds.map((nodeId) => drawnFontsOf(cdp, nodeId)));
}

/**
 * Every way the texts in the scope root leave the app's fonts: a family of their own, a weight the file does
 * not hold, or a stand-in drawn in place of the file or beside it. With the evidence a capture records.
 */
export async function fontFindings(
  page: Page,
  root: string,
): Promise<{ findings: DriftFinding[]; evidence: FontEvidence }> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { found, marked, problems, loaded } = await page.evaluate(markTexts, {
      root,
      fonts: APP_FONTS,
      attribute: MARK,
    });
    const drawn = await drawnFonts(cdp);
    if (drawn.length !== marked.length)
      throw new Error(`The font check marked ${marked.length} texts, but the browser found ${drawn.length}.`);
    const byFamily: Record<string, string[]> = {};
    const standIns = marked.flatMap(({ family, text }, index) => {
      const fonts = drawn[index] ?? [];
      byFamily[family] = [...new Set([...(byFamily[family] ?? []), ...fonts])].toSorted();
      const file = Object.entries(APP_FONTS).find(([name]) => name === family)?.[1].file;
      return fonts.length === 1 && fonts[0] === file
        ? []
        : [`${text} in ${family} is drawn with ${fonts.join(', ') || 'nothing'}, not with ${file} alone`];
    });
    return {
      findings: [...(found ? [] : ['no scope to measure']), ...problems, ...standIns].map((problem) => ({
        rule: 'font',
        found: problem,
        where: root,
      })),
      evidence: { loaded, drawn: byFamily, texts: marked.length },
    };
  } finally {
    await page.evaluate(unmarkTexts, MARK);
    await cdp.detach();
  }
}
