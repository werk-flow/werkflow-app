// What the self-test prints about the binaries it ran with, so a result on
// another machine can be traced to its toolchain: Tesseract's version and the
// SIMD paths it found (its arithmetic, and so its reading of a hard page,
// depends on them), ImageMagick's version and the resource limits of its
// policy that can stop a large photo.

const MAGICK_LIMITS = ['Memory', 'Area', 'Width', 'Height'] as const;

const firstLine = (output: string | null) => {
  const line = output?.split('\n')[0]?.trim() ?? '';
  return line === '' ? 'unknown' : line;
};

/** Lines naming the toolchain, from `tesseract --version`, `<magick> -version` and `<magick> -list resource`; null where a call failed. */
export function describeToolchain(output: {
  tesseractVersion: string | null;
  magickVersion: string | null;
  magickResources: string | null;
}): string[] {
  const simd = [
    ...(output.tesseractVersion ?? '').matchAll(/^\s*Found (AVX\w*|FMA|SSE[\w.]*|NEON|OpenMP)\b/gm),
  ].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
  const limits = MAGICK_LIMITS.flatMap((name) => {
    const value = new RegExp(`^\\s*${name}:\\s*(\\S+)`, 'm').exec(output.magickResources ?? '')?.[1];
    return value === undefined ? [] : [`${name.toLowerCase()} ${value}`];
  });
  return [
    `tesseract: ${firstLine(output.tesseractVersion)}${simd.length > 0 ? ` (${simd.join(', ')})` : ''}`,
    `ImageMagick: ${firstLine(output.magickVersion)
      .replace(/^Version:\s*/, '')
      .replace(/\s+https?:\S*.*$/, '')}`,
    `ImageMagick limits: ${limits.length > 0 ? limits.join(', ') : 'unknown'}`,
  ];
}
