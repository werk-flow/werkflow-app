import { expect, test } from 'bun:test';
import { jpegName } from './image-type';

test('a converted photo has a JPEG ending within the document name limit', () => {
  expect(jpegName('IMG_1.HEIC')).toBe('IMG_1.jpg');
  expect(jpegName('IMG_1.JPEG')).toBe('IMG_1.JPEG');
  expect(jpegName('Heizung 2.1 vorher')).toBe('Heizung 2.1 vorher.jpg');
  expect(jpegName('x'.repeat(255))).toHaveLength(254);
});
