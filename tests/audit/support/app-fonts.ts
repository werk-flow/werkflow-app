import { expect, type CDPSession, type Page } from '@playwright/test';
import { APP_FONTS } from '../../../lib/testing/drift/fonts';

/** Each font variable of app/layout.tsx and the family its file names itself. */
const FILE_FAMILIES = Object.fromEntries(
  Object.entries(APP_FONTS).map(([family, { file }]) => [family, file]),
);

/** The first visible element whose own text is set in `family`. Runs in the page. */
function firstTextIn(family: string): Element | null {
  return (
    [...document.body.querySelectorAll('*')].find(
      (element) =>
        element.checkVisibility({ visibilityProperty: true }) &&
        [...element.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && /[a-z\d]/i.test(node.nodeValue ?? ''),
        ) &&
        getComputedStyle(element).fontFamily.split(',')[0]?.replace(/["']/g, '').trim() === family,
    ) ?? null
  );
}

/** The fonts the browser drew the first text of `family` with; null when no visible text uses it. */
async function drawnWith(cdp: CDPSession, family: string): Promise<string[] | null> {
  const { result } = await cdp.send('Runtime.evaluate', {
    expression: `(${firstTextIn.toString()})(${JSON.stringify(family)})`,
  });
  if (!result.objectId) return null;
  const { nodeId } = await cdp.send('DOM.requestNode', { objectId: result.objectId });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  return fonts.filter((font) => font.isCustomFont).map((font) => font.familyName);
}

/**
 * Shows the page in the app's own fonts and proves it. A font that misses the first paint is not
 * used in that document (`font-display: optional`, app/layout.tsx), so on a busy machine a page can
 * keep its stand-ins, while `document.fonts` still calls the late font loaded. An image or a
 * measured reference needs the real one: the loaded page waits for its fonts here, and the browser
 * names the font it drew each role with. Chromium only.
 */
export async function showAppFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (const sheet of document.styleSheets)
      for (const rule of sheet.cssRules)
        if (rule instanceof CSSFontFaceRule && rule.style.getPropertyValue('font-display') === 'optional')
          rule.style.setProperty('font-display', 'block');
    // The layout starts the loads that `ready` then waits for.
    document.body.getBoundingClientRect();
    await document.fonts.ready;
  });
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    await cdp.send('DOM.getDocument', { depth: 0 });
    for (const [family, file] of Object.entries(FILE_FAMILIES)) {
      const fonts = await drawnWith(cdp, family);
      if (fonts) expect(fonts, `the text in ${family} is drawn with its own font`).toContain(file);
    }
  } finally {
    await cdp.detach();
  }
}
