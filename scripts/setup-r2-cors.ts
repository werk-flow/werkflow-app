// Configure browser uploads and downloads with `bun scripts/setup-r2-cors.ts`.
// Match NEXT_PUBLIC_SITE_URL to the staging or production bucket. This script always allows localhost.
// Normally use the Cloudflare dashboard. The script needs bucket admin access because
// runtime tokens only manage objects (docs/technical/environments.md).

import { GetBucketCorsCommand, PutBucketCorsCommand, S3Client } from '@aws-sdk/client-s3';

const accountId = process.env.R2_ACCOUNT_ID;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
const bucketName = process.env.R2_BUCKET_NAME;
const jurisdiction = process.env.R2_JURISDICTION ?? 'eu';

if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
  console.error(
    'Missing R2 env vars. Need R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME.',
  );
  process.exit(1);
}

const origins = new Set<string>(['http://localhost:3000', 'http://127.0.0.1:3000']);

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
const localOnly = process.env.R2_CORS_LOCAL_ONLY === '1';

if (siteUrl) {
  try {
    origins.add(new URL(siteUrl).origin);
  } catch {
    console.error('Invalid NEXT_PUBLIC_SITE_URL. Set the site URL for the configured bucket.');
    process.exit(1);
  }
} else if (!localOnly) {
  console.error(
    'Set NEXT_PUBLIC_SITE_URL for the staging or production bucket. ' +
      'Without it, R2_CORS_LOCAL_ONLY=1 allows only localhost and breaks uploads from the deployed app.',
  );
  process.exit(1);
}

const segment = jurisdiction ? `${jurisdiction}.` : '';
const client = new S3Client({
  region: 'auto',
  endpoint: `https://${accountId}.${segment}r2.cloudflarestorage.com`,
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
});

await client.send(
  new PutBucketCorsCommand({
    Bucket: bucketName,
    CORSConfiguration: {
      CORSRules: [
        {
          AllowedOrigins: Array.from(origins),
          AllowedMethods: ['GET', 'PUT', 'HEAD'],
          AllowedHeaders: ['content-type'],
          MaxAgeSeconds: 3600,
        },
      ],
    },
  }),
);

const current = await client.send(new GetBucketCorsCommand({ Bucket: bucketName }));
console.log(`CORS configuration applied to bucket "${bucketName}":`);
console.log(JSON.stringify(current.CORSRules, null, 2));
