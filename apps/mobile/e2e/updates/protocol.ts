import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from '@werkflow/contracts/zod';
import { APP_VARIANTS } from '../../src/variant';

const androidFiles = z.object({
  bundle: z.string(),
  assets: z.array(z.object({ path: z.string(), ext: z.string() })),
});
const metadata = z.object({ fileMetadata: z.object({ android: androidFiles }) });

// Expo Updates v1: https://docs.expo.dev/technical-specs/expo-updates-1/
// The test app has no update signing key. Hash the bytes we serve, including the Hermes bundle.
export function androidUpdate(folder: string, runtimeVersion: string, createdAt: string) {
  const { bundle, assets } = metadata.parse(JSON.parse(readFileSync(join(folder, 'metadata.json'), 'utf8')))
    .fileMetadata.android;
  const files = new Map<string, { bytes: Buffer; contentType: string }>();
  function asset(path: string, ext: string) {
    const bytes = readFileSync(join(folder, path));
    const hash = createHash('sha256').update(bytes).digest('base64url');
    const key = basename(path);
    const route = `/assets/${key}`;
    const contentType = Bun.file(`asset.${ext}`).type || 'application/octet-stream';
    files.set(route, { bytes, contentType });
    return {
      key,
      hash,
      ...(ext === 'js' ? {} : { fileExtension: `.${ext}` }),
      contentType,
      url: APP_VARIANTS.test.backendUrl + route,
    };
  }
  const manifest = {
    id: crypto.randomUUID(),
    createdAt,
    runtimeVersion,
    launchAsset: asset(bundle, 'js'),
    assets: assets.map(({ path, ext }) => asset(path, ext)),
    metadata: {},
    extra: {},
  };
  return { manifest, files };
}

export const UPDATE_HEADERS = {
  'expo-protocol-version': '1',
  'expo-sfv-version': '0',
  'cache-control': 'private, max-age=0',
};

export function multipartUpdate(
  part: { manifest: ReturnType<typeof androidUpdate>['manifest'] } | { rollbackAt: string },
) {
  const boundary = crypto.randomUUID();
  const [name, value] =
    'manifest' in part
      ? ['manifest', part.manifest]
      : ['directive', { type: 'rollBackToEmbedded', parameters: { commitTime: part.rollbackAt } }];
  return {
    headers: { ...UPDATE_HEADERS, 'content-type': `multipart/mixed; boundary=${boundary}` },
    body: [
      `--${boundary}`,
      `Content-Disposition: form-data; name="${name}"`,
      'Content-Type: application/json',
      '',
      JSON.stringify(value),
      `--${boundary}--`,
      '',
    ].join('\r\n'),
  };
}
