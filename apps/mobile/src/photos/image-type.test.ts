import { expect, test } from 'bun:test';
import { jobPhotoUploadTicketRequestSchema } from '@werkflow/contracts/uploads';
import { imageTypeOf, namedAs, PICTURE_TYPES } from './image-type';

const bytes = (text: string): Uint8Array => Uint8Array.from(text, (letter) => letter.charCodeAt(0));

test('a picture is what its first bytes say', () => {
  for (const [head, type] of [
    ['\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01', 'image/jpeg'],
    ['\xff\xd8\xff\xe1\x12\x34Exif\x00\x00', 'image/jpeg'],
    ['\x89PNG\r\n\x1a\n\x00\x00\x00\r', 'image/png'],
    ['RIFF\x10\x20\x00\x00WEBPVP8 ', 'image/webp'],
    ['\x00\x00\x00\x24ftypheic\x00\x00', 'image/heic'],
    ['\x00\x00\x00\x24ftyphevc\x00\x00', 'image/heic'],
    ['\x00\x00\x00\x24ftypmif1\x00\x00', 'image/heif'],
    ['\x00\x00\x00\x18ftypmp42', null],
    ['GIF89a\x01\x00\x01\x00', null],
    ['%PDF-1.7', null],
    ['', null],
  ] as const)
    expect(imageTypeOf(bytes(head)), head).toBe(type);
});

test('the phone knows the types the server takes, and no other', () => {
  expect(new Set<string>(PICTURE_TYPES)).toEqual(
    new Set<string>(jobPhotoUploadTicketRequestSchema.shape.contentType.options),
  );
});

test('a name gets the ending of what the file is, and a fitting one stays', () => {
  expect(namedAs('IMG_1.HEIC', 'image/jpeg')).toBe('IMG_1.jpg');
  expect(namedAs('IMG_1.JPEG', 'image/jpeg')).toBe('IMG_1.JPEG');
  expect(namedAs('Heizung 2.1 vorher', 'image/jpeg')).toBe('Heizung 2.1 vorher.jpg');
  expect(namedAs('IMG_1.heic', 'image/heic')).toBe('IMG_1.heic');
  expect(namedAs('x'.repeat(255), 'image/png')).toHaveLength(254);
});
