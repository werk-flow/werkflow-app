import type { CDPSession, Page } from '@playwright/test';
import type { DriftFinding } from './grundlagen';

// The fonts a rendered screen draws (#848, "No drift"): every visible text in the scope root is set in one of
// the app's families, at a weight its file holds, and the browser drew it with that file and nothing else.
// `document.fonts` can call a font loaded while the page keeps its stand-in (`font-display: optional`), so
// the proof is the font the browser names for each text (CSS.getPlatformFontsForNode). Chromium only.

/** Each family app/layout.tsx wires (next/font names it after its constant): its file's own name and weights. */
export const APP_FONTS = {
  textFont: { file: 'WerkFlow Text', weights: [400, 600] },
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

/** The mark on each text the browser is asked about while a check runs. */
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
  for (const element of root ? [root, ...root.querySelectorAll('*')] : []) {
    const own = [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && /[\p{L}\p{N}]/u.test(node.nodeValue ?? ''),
    );
    if (!own || element.closest('svg') || !element.checkVisibility(shown)) continue;
    const style = getComputedStyle(element);
    const family = style.fontFamily.split(',')[0]?.replace(/["']/g, '').trim() ?? '';
    const weight = Number(style.fontWeight);
    const font = Object.entries(fonts).find(([name]) => name === family)?.[1];
    // Named by its tag, part and region, never by its words, so equal breaches read the same.
    const slot = element.closest('[data-slot]')?.getAttribute('data-slot');
    const region = element.closest('[data-pattern-region]')?.getAttribute('data-pattern-region');
    const text = `a ${element.tagName.toLowerCase()}${slot ? ` of ${slot}` : ''} in ${region ?? 'the scope'}`;
    if (!font) problems.push(`${text} is set in ${family}, not in ${names.join(', ')}`);
    else if (weight < font.weights[0] || weight > font.weights[1])
      problems.push(`${text} asks ${family} for weight ${weight}, which its file does not hold`);
    else {
      element.setAttribute(attribute, '');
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

/** The fonts the browser drew each marked text with, in document order, as the marks were set. */
async function drawnFonts(cdp: CDPSession): Promise<string[][]> {
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: `[${MARK}]` });
  const drawn: string[][] = [];
  for (const nodeId of nodeIds) {
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    drawn.push(fonts.map((font) => font.familyName));
  }
  return drawn;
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
