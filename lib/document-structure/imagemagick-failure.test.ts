import { describe, expect, test } from 'bun:test';
import { imageMagickFailure } from './imagemagick-failure';

// ImageMagick 7.1.2's own stderr for synthetic failures (Ubuntu 26.04's
// packages and policy.xml), the temporary file names shortened.

const EXHAUSTED = `magick: cache resources exhausted \`/dev/shm/werkflow-probe-a/magick-x' @ error/cache.c/OpenPixelCache/3996.
magick: No IDATs written into file \`-' @ error/png.c/MagickPNGError/1305.`;
const TOO_WIDE = `magick: width or height exceeds limit \`/dev/shm/werkflow-probe-a/magick-x' (4000x3000) > (1000x32000) @ error/cache.c/OpenPixelCache/3775.`;
const TIME = `magick: time limit exceeded \`-' @ error/cache.c/GetImagePixelCache/1743.`;
const POLICY = `magick: attempt to perform an operation not allowed by the security policy \`JPEG' @ error/constitute.c/IsCoderAuthorized/454.`;
const NOT_JPEG = `magick: Not a JPEG file: starts with 0x68 0x65 \`/dev/shm/werkflow-probe-a/magick-x' @ error/jpeg.c/JPEGErrorHandler/347.`;
const TRUNCATED_PNG = `magick: Expected 8192 bytes; found 5158 bytes \`/dev/shm/werkflow-probe-a/magick-x' @ warning/png.c/MagickPNGWarningHandler/1531.
magick: unexpected end-of-file \`/dev/shm/werkflow-probe-a/magick-x' @ error/png.c/MagickPNGError/1305.`;
const DAMAGED_JPEG = `magick: Premature end of JPEG file \`/dev/shm/werkflow-probe-a/magick-x' @ warning/jpeg.c/JPEGWarningHandler/433.`;

describe('ImageMagick failure class', () => {
  test('an exceeded memory, size or time limit is a resource limit, though the PNG writer fails after it', () => {
    for (const stderr of [EXHAUSTED, TOO_WIDE, TIME])
      expect(imageMagickFailure(stderr, null)).toBe('resource limit');
  });

  test('a policy.xml refusal of the coder is named as such, not as an unreadable image', () => {
    expect(imageMagickFailure(POLICY, null)).toBe('refused by policy');
    expect(imageMagickFailure(POLICY.replace(/attempt to .* policy/, 'not authorized'), null)).toBe(
      'refused by policy',
    );
  });

  test('an error of the decoder is an unreadable image; its warnings alone are not', () => {
    expect(imageMagickFailure(NOT_JPEG, null)).toBe('unreadable image');
    expect(imageMagickFailure(TRUNCATED_PNG, null)).toBe('unreadable image');
    expect(imageMagickFailure(DAMAGED_JPEG, null)).toBe('other error');
  });

  test('a call stopped by a signal, such as the kernel out of memory, says so whatever it printed', () => {
    expect(imageMagickFailure(EXHAUSTED, 'SIGKILL')).toBe('stopped by a signal');
  });

  test('anything else, an empty stderr included, is another error', () => {
    expect(imageMagickFailure('', null)).toBe('other error');
    expect(
      imageMagickFailure("magick: unable to open image `x' @ error/draw.c/RenderMVGContent/4300.", null),
    ).toBe('other error');
  });
});
