// An in-memory bucket behind the actual storage adapter: only the S3 client's
// transport is replaced, so no request leaves the process. Install it before
// the first import of `@/lib/storage/r2`, in a fixture that runs in its own
// process, because it sets the storage configuration and replaces the transport.
import { spyOn } from 'bun:test';
import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';

/** A body a fixture seeds as bytes stays bytes; one the adapter wrote is kept as UTF-8 text. */
type StoredObject = { body: string | Uint8Array; contentType: string };

const BUCKET_NAME = 'synthetic-bucket';

function notFound(): S3ServiceException {
  return new S3ServiceException({ name: 'NoSuchKey', $fault: 'client', $metadata: { httpStatusCode: 404 } });
}

/** What S3 and R2 answer a conditional put whose `If-None-Match: *` finds the key taken. */
function preconditionFailed(): S3ServiceException {
  return new S3ServiceException({
    name: 'PreconditionFailed',
    $fault: 'client',
    $metadata: { httpStatusCode: 412 },
  });
}

function bodyText(body: unknown): string {
  return body instanceof Uint8Array ? Buffer.from(body).toString('utf8') : String(body);
}

/**
 * The bucket's objects by key: a test writes an upload into it and reads what
 * the adapter left. `writes`, when given, receives each copy, put and delete
 * in the order the adapter sent them, as `<command> <key>`.
 */
export function installInMemoryBucket(writes?: string[]): Map<string, StoredObject> {
  process.env.R2_ACCOUNT_ID = 'synthetic-account';
  process.env.R2_ACCESS_KEY_ID = 'synthetic-key';
  process.env.R2_SECRET_ACCESS_KEY = 'synthetic-secret';
  process.env.R2_BUCKET_NAME = BUCKET_NAME;
  process.env.R2_ENDPOINT = 'http://storage.invalid';

  const bucket = new Map<string, StoredObject>();
  spyOn(S3Client.prototype, 'send').mockImplementation(async (command: unknown) => {
    if (command instanceof CopyObjectCommand) {
      const source = bucket.get(String(command.input.CopySource).replace(`${BUCKET_NAME}/`, ''));
      if (!source) throw notFound();
      writes?.push(`copy ${String(command.input.Key)}`);
      bucket.set(String(command.input.Key), { ...source });
      return {};
    }
    if (command instanceof PutObjectCommand) {
      if (command.input.IfNoneMatch === '*' && bucket.has(String(command.input.Key)))
        throw preconditionFailed();
      writes?.push(`put ${String(command.input.Key)}`);
      bucket.set(String(command.input.Key), {
        body: bodyText(command.input.Body),
        contentType: String(command.input.ContentType),
      });
      return {};
    }
    if (command instanceof DeleteObjectsCommand) {
      for (const object of command.input.Delete?.Objects ?? []) {
        writes?.push(`delete ${String(object.Key)}`);
        bucket.delete(String(object.Key));
      }
      return {};
    }
    if (command instanceof ListObjectsV2Command) {
      const prefix = String(command.input.Prefix);
      const keys = [...bucket.keys()].filter((key) => key.startsWith(prefix)).sort();
      return { Contents: keys.map((Key) => ({ Key })), IsTruncated: false };
    }
    if (command instanceof GetObjectCommand) {
      const object = bucket.get(String(command.input.Key));
      if (!object) throw notFound();
      const bytes = typeof object.body === 'string' ? Buffer.from(object.body) : object.body;
      return { Body: { transformToByteArray: async () => new Uint8Array(bytes) } };
    }
    if (command instanceof HeadObjectCommand) {
      const object = bucket.get(String(command.input.Key));
      if (!object) throw notFound();
      return { ContentLength: Buffer.byteLength(object.body), ContentType: object.contentType };
    }
    throw new Error('a command outside this fixture reached the storage client');
  });
  return bucket;
}
