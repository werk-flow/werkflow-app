import { describe, expect, test } from 'bun:test';
import { describeToolchain } from './toolchain';

// The self-test's toolchain lines, from the binaries' own output as Ubuntu
// 24.04's packages print it.

const TESSERACT = `tesseract 5.3.4
 leptonica-1.82.0
  libgif 5.2.1 : libjpeg 8d (libjpeg-turbo 2.1.5) : libpng 1.6.43
 Found AVX512BW
 Found AVX2
 Found FMA
 Found SSE4.1
 Found OpenMP 201511
 Found libarchive 3.7.2 zlib/1.3
 Found libcurl/8.5.0 OpenSSL/3.0.13
`;

const MAGICK = `Version: ImageMagick 6.9.12-98 Q16 x86_64 18038 https://legacy.imagemagick.org
Copyright: (C) 1999 ImageMagick Studio LLC
`;

const RESOURCES = `Resource limits:
  Width: 32KP
  Height: 32KP
  List length: unlimited
  Area: 256MP
  Memory: 1GiB
  Map: 2GiB
  Disk: 2GiB
`;

describe('structure probe self-test toolchain lines', () => {
  test('name the Tesseract version with its SIMD paths, the ImageMagick version and the limits that can stop a photo', () => {
    expect(
      describeToolchain({ tesseractVersion: TESSERACT, magickVersion: MAGICK, magickResources: RESOURCES }),
    ).toEqual([
      'tesseract: tesseract 5.3.4 (AVX512BW, AVX2, FMA, SSE4.1, OpenMP)',
      'ImageMagick: ImageMagick 6.9.12-98 Q16 x86_64 18038',
      'ImageMagick limits: memory 1GiB, area 256MP, width 32KP, height 32KP',
    ]);
  });

  test('a call that failed reads as unknown instead of hiding the line', () => {
    expect(describeToolchain({ tesseractVersion: null, magickVersion: null, magickResources: null })).toEqual(
      ['tesseract: unknown', 'ImageMagick: unknown', 'ImageMagick limits: unknown'],
    );
  });
});
