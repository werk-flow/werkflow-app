// check:changed scans lib/incoming-invoices/*.ts
import { describe, expect, spyOn, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import fc from 'fast-check';
import {
  PDFArray,
  PDFBool,
  PDFContext,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFObjectParser,
  PDFRef,
  PDFString,
  type PDFObject,
} from 'pdf-lib';

import { NotReadable } from './model';
import { readPdfObject, type PdfValue } from './pdf-object';

// Property tests (docs/technical/testing.md, "Property tests"): pdf-lib is the oracle. An object it
// wrote, or one spelled in any way the specification allows, reads the same with both.

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

function plain(object: PDFObject): PdfValue {
  if (object === PDFNull) return null;
  if (object instanceof PDFBool) return object.asBoolean();
  if (object instanceof PDFNumber) return object.asNumber();
  if (object instanceof PDFName) return { kind: 'name', name: latin1(object.asBytes()) };
  if (object instanceof PDFString || object instanceof PDFHexString)
    return { kind: 'string', bytes: latin1(object.asBytes()) };
  if (object instanceof PDFRef)
    return { kind: 'reference', number: object.objectNumber, generation: object.generationNumber };
  if (object instanceof PDFArray) return object.asArray().map(plain);
  if (object instanceof PDFDict)
    return new Map(object.entries().map(([name, value]) => [latin1(name.asBytes()), plain(value)]));
  throw new Error('An object the generators below do not write.');
}
const withPdfLib = (text: string) =>
  plain(PDFObjectParser.forBytes(Buffer.from(text, 'latin1'), PDFContext.create()).parseObject());

const digits = '0123456789ABCDEF';
const regular = 'ABCYZabcyz0189-_.+*!?$&@^~|\u00e4\u00ff';
const chars = (from: string) => fc.constantFrom(...from);
const joined = (part: fc.Arbitrary<string>, maxLength = 8) =>
  fc.array(part, { maxLength }).map((parts) => parts.join(''));

const nameArbitrary = joined(
  fc.oneof(
    chars(regular),
    // pdf-lib takes capital digits only; the small ones have their own test.
    fc.tuple(chars('234567'), chars(digits)).map(([high, low]) => `#${high}${low}`),
  ),
).map((name) => `/${name}`);

const literalArbitrary = fc.letrec<{ text: string }>((tie) => ({
  text: joined(
    fc.oneof(
      { depthSize: 'small', withCrossShrink: true },
      chars(`${regular} \n\t%<>[]{}/`),
      fc.constantFrom('\\n', '\\r', '\\t', '\\b', '\\f', '\\(', '\\)', '\\\\', '\\x', '\\\n', '\\8'),
      fc.integer({ min: 0, max: 0o777 }).map((code) => `\\${code.toString(8)}`),
      tie('text').map((inside) => `(${inside})`),
    ),
  ),
})).text;

const numberArbitrary = fc.oneof(
  fc.integer({ min: -999_999_999, max: 999_999_999 }).map(String),
  fc
    .tuple(
      fc.constantFrom('', '+', '-'),
      fc.constantFrom('', '0', '00', '17'),
      fc.integer({ min: 0, max: 99_999 }),
    )
    .map(([sign, whole, part]) => `${sign}${whole}.${part}`),
  fc.nat(9_999).map((whole) => `${whole}.`),
);
const gapArbitrary = joined(fc.constantFrom(' ', '\n', '\r\n', '\t', '\0', '\f', '% (<<endobj\n'), 3);
const spaced = (part: fc.Arbitrary<string>) =>
  fc.tuple(gapArbitrary, part, fc.constantFrom(' ', '\r', '%)\n')).map((parts) => parts.join(''));

/** The text of an object, spelled in any allowed way. */
const textArbitrary = fc.letrec<{ value: string; array: string; dictionary: string }>((tie) => ({
  value: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    spaced(fc.constantFrom('true', 'false', 'null')),
    spaced(numberArbitrary),
    spaced(nameArbitrary),
    literalArbitrary.map((text) => `(${text})`),
    joined(chars(`${digits}abcdef`), 9).map((hex) => `<${hex}>`),
    spaced(fc.tuple(fc.nat(99_999), fc.nat(9)).map(([number, generation]) => `${number} ${generation} R`)),
    tie('array'),
    tie('dictionary'),
  ),
  array: fc.tuple(joined(tie('value'), 5), gapArbitrary).map(([elements, gap]) => `[${elements}${gap}]`),
  dictionary: fc
    .tuple(
      joined(
        fc.tuple(spaced(nameArbitrary), tie('value')).map((entry) => entry.join('')),
        5,
      ),
      gapArbitrary,
    )
    .map(([entries, gap]) => `<<${entries}${gap}>>`),
})).value;

describe('One object of a stranger’s PDF', () => {
  test('reads as pdf-lib reads it, however it is spelled', () => {
    fc.assert(
      fc.property(textArbitrary, (text) => {
        expect(readPdfObject(text).value).toEqual(withPdfLib(text));
      }),
    );
  });

  test('that pdf-lib wrote reads as pdf-lib reads it back', () => {
    const context = PDFContext.create();
    const objectArbitrary = fc.letrec<{ value: PDFObject; array: PDFObject; dictionary: PDFObject }>(
      (tie) => ({
        value: fc.oneof(
          { depthSize: 'small', withCrossShrink: true },
          fc.boolean().map((flag) => (flag ? PDFBool.True : PDFBool.False)),
          fc.integer().map((value) => PDFNumber.of(value / 1_000)),
          joined(chars(regular)).map((name) => PDFName.of(name)),
          literalArbitrary.map((text) => PDFString.of(text)),
          fc.string({ unit: 'binary' }).map((text) => PDFHexString.fromText(text)),
          fc.nat(99_999).map((number) => PDFRef.of(number)),
          fc.constant(PDFNull),
          tie('array'),
          tie('dictionary'),
        ),
        array: fc.array(tie('value'), { maxLength: 5 }).map((elements) => {
          const array = PDFArray.withContext(context);
          for (const element of elements) array.push(element);
          return array;
        }),
        dictionary: fc
          .array(fc.tuple(joined(chars(regular)), tie('value')), { maxLength: 5 })
          .map((entries) =>
            PDFDict.fromMapWithContext(
              new Map(entries.map(([name, value]) => [PDFName.of(name), value])),
              context,
            ),
          ),
      }),
    ).value;
    fc.assert(
      fc.property(objectArbitrary, (object) => {
        const text = `${object.toString()} endobj`;
        expect(readPdfObject(text).value).toEqual(withPdfLib(text));
      }),
    );
  });

  test('ends where its value ends, or is refused without a word in the log', () => {
    const printed = (['log', 'warn', 'error'] as const).map((level) => spyOn(console, level));
    const junk = joined(
      fc.oneof(
        chars('()<>[]{}/%\\ \n\r019.+-Rtfn#'),
        fc.constantFrom('<<', '>>', 'true', '1 0 R', '99999999999999999999'),
      ),
      40,
    );
    try {
      fc.assert(
        fc.property(junk, (text) => {
          try {
            const { value, end } = readPdfObject(text);
            expect(end).toBeLessThanOrEqual(text.length);
            expect(readPdfObject(text.slice(0, end)).value).toEqual(value);
          } catch (error) {
            if (!(error instanceof NotReadable)) throw error;
          }
        }),
      );
      for (const spy of printed) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of printed) spy.mockRestore();
    }
  });
});

describe('What the oracle does not cover', () => {
  test('follows the specification where pdf-lib does not', () => {
    const text = (bytes: string): PdfValue => ({ kind: 'string', bytes });
    expect(readPdfObject('/a#2fb#2Fc').value).toEqual({ kind: 'name', name: 'a/b/c' });
    expect(readPdfObject('(a\\\r\nb)').value).toEqual(text('ab'));
    expect(readPdfObject('<41 4\n2 5>').value).toEqual(text('ABP'));
  });

  test('refuses an object cut short, nested too deep or longer than its bound', () => {
    const nested = (depth: number) => '['.repeat(depth) + ']'.repeat(depth);
    expect(readPdfObject(nested(33)).end).toBe(66);
    const refused = [
      '',
      '<<',
      '<< /A',
      '<< 1 2 >>',
      '[1',
      '(a',
      '(a\\',
      '<4',
      '<4G>',
      '1.2.3',
      'R',
      '>>',
      ')',
    ];
    for (const text of [...refused, nested(34), `(${'a'.repeat(16_383)})`, `${' '.repeat(16_380)}12345 `])
      expect(() => readPdfObject(text)).toThrow(NotReadable);
    expect(readPdfObject(`(${'a'.repeat(16_382)})`).end).toBe(16_384);
  });

  test('no module here loads pdf-lib, which keeps every name it ever read', () => {
    const modules = readdirSync(import.meta.dir).filter((file) => !file.includes('.test.'));
    expect(modules).toContain('pdf-object.ts');
    for (const file of modules)
      expect(readFileSync(`${import.meta.dir}/${file}`, 'utf8')).not.toMatch(/['"]pdf-lib/);
  });
});
