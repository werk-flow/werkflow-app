import { describe, expect, test } from 'bun:test';
import { isTextPage, parseBboxLayout, parseOsd, parseTesseractTsv } from './extractor-output';

const BBOX_LAYOUT = `<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head></head><body><doc>
  <page width="595.000000" height="842.000000">
    <flow>
      <block xMin="50.000000" yMin="48.512000" xMax="243.872000" yMax="63.312000">
        <line xMin="50.000000" yMin="48.512000" xMax="243.872000" yMax="63.312000">
          <word xMin="50.000000" yMin="48.512000" xMax="109.600000" yMax="63.312000">Angebot</word>
          <word xMin="114.048000" yMin="48.512000" xMax="135.376000" yMax="63.312000">K&amp;S</word>
        </line>
        <line xMin="50.0" yMin="70.0" xMax="90.0" yMax="80.0">
          <word xMin="50.0" yMin="70.0" xMax="90.0" yMax="80.0">Grüße</word>
        </line>
      </block>
    </flow>
  </page>
  <page width="595.000000" height="842.000000">
  </page>
</doc></body></html>`;

const TSV = [
  'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
  '1\t1\t0\t0\t0\t0\t0\t0\t1654\t2339\t-1\t',
  '2\t1\t1\t0\t0\t0\t140\t100\t500\t40\t-1\t',
  '5\t1\t1\t1\t1\t1\t140\t100\t200\t40\t96.5\tRegiebericht',
  '5\t1\t1\t1\t1\t2\t360\t100\t60\t40\t91.25\tNr.',
  '5\t1\t1\t1\t2\t1\t140\t160\t120\t40\t88\tDatum:',
  '5\t1\t2\t1\t1\t1\t900\t100\t80\t40\t-1\t ',
  '5\t1\t2\t1\t1\t2\t900\t100\t80\t40\t77\tStd.',
].join('\n');

describe('structure probe extractor output', () => {
  test('pdftotext -bbox-layout gives pages, blocks, lines and words with boxes and decoded entities', () => {
    const pages = parseBboxLayout(BBOX_LAYOUT);
    expect(pages).toHaveLength(2);
    expect(pages[0]?.blocks[0]?.lines.map((line) => line.words.map((word) => word.text))).toEqual([
      ['Angebot', 'K&S'],
      ['Grüße'],
    ]);
    expect(pages[0]?.blocks[0]?.lines[0]?.words[0]?.box).toEqual([50, 48.512, 109.6, 63.312]);
    expect(pages[1]).toMatchObject({ number: 2, width: 595, height: 842, blocks: [] });
  });

  test('Tesseract TSV gives the page size, lines by block, paragraph and line, and word confidences', () => {
    const page = parseTesseractTsv(TSV, 3, { rotation: 90, rotationConfidence: 12.5 });
    expect(page).toMatchObject({
      number: 3,
      width: 1654,
      height: 2339,
      ocr: { rotation: 90, rotationConfidence: 12.5 },
    });
    expect(
      page.blocks.map((block) => block.lines.map((line) => line.words.map((word) => word.text))),
    ).toEqual([[['Regiebericht', 'Nr.'], ['Datum:']], [['Std.']]]);
    expect(page.blocks[0]?.lines[0]?.words[1]).toEqual({
      text: 'Nr.',
      box: [360, 100, 420, 140],
      confidence: 91.25,
    });
  });

  test('Tesseract OSD gives the rotation and its confidence, or nothing', () => {
    const osd =
      'Page number: 0\nOrientation in degrees: 90\nRotate: 270\nOrientation confidence: 14.61\nScript: Latin\n';
    expect(parseOsd(osd)).toEqual({ rotation: 270, rotationConfidence: 14.61 });
    expect(parseOsd('Too few characters. Skipping this page\n')).toBeNull();
  });

  test('a page is a text page when its words cover enough of it; a scan with a stamp in its text layer is not', () => {
    const word = (x: number, y: number, text: string) =>
      `<word xMin="${x}" yMin="${y}" xMax="${x + 60}" yMax="${y + 12}">${text}</word>`;
    const page = (lines: string[]) =>
      `<page width="595" height="842"><flow><block><line>${lines.join('')}</line></block></flow></page>`;
    const textLines = Array.from({ length: 80 }, (_, index) =>
      word(50 + (index % 6) * 80, 60 + Math.floor(index / 6) * 16, 'Wartung'),
    );
    const pages = parseBboxLayout(
      `<doc>${page(textLines)}${page([word(500, 810, 'Seite'), word(540, 810, '1')])}${page([])}</doc>`,
    );
    expect(pages.map(isTextPage)).toEqual([true, false, false]);
  });
});
