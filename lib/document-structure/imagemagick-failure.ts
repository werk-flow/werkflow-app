// Why an ImageMagick call failed, as one of a few fixed classes. Its stderr
// can quote a file name or bytes of the page („Not a JPEG file: starts with
// 0x.. 0x..“), so only the location tag of each error line
// („@ error/cache.c/OpenPixelCache/3996“) and a few fixed phrases of
// ImageMagick's own are matched; nothing of the text is kept or printed.

export type ImageMagickFailure =
  | 'resource limit'
  | 'refused by policy'
  | 'unreadable image'
  | 'stopped by a signal'
  | 'other error';

// An error or fatal line, never a warning: a damaged JPEG warns and is still read.
const ERROR_LINE = /^(.*) @ (?:error|fatal)\/([\w-]+)\.c\/\w+\/\d+\.?$/;
// The pixel cache and resource modules report every exceeded policy limit.
const RESOURCE_MODULES = new Set(['cache', 'resource', 'memory']);
const RESOURCE_REASON = /resources exhausted|memory allocation failed|exceeds limit|limit exceeded/i;
// ImageMagick 7 and 6 words for a policy.xml refusal.
const POLICY_REASON = /not allowed by the security policy|not authorized/;
// The decoders and the code that picks them.
const READING_MODULES = new Set(['jpeg', 'png', 'constitute', 'blob']);

/** The class of a failed ImageMagick call, from its stderr and the signal that stopped it. */
export function imageMagickFailure(stderr: string, signal: string | null): ImageMagickFailure {
  if (signal !== null) return 'stopped by a signal';
  const errors = stderr.split('\n').flatMap((line) => {
    const match = ERROR_LINE.exec(line.trim());
    return match === null ? [] : [{ reason: match[1] ?? '', module: match[2] ?? '' }];
  });
  if (errors.some(({ reason, module }) => RESOURCE_MODULES.has(module) || RESOURCE_REASON.test(reason)))
    return 'resource limit';
  if (errors.some(({ reason }) => POLICY_REASON.test(reason))) return 'refused by policy';
  if (errors.some(({ module }) => READING_MODULES.has(module))) return 'unreadable image';
  return 'other error';
}
