// Document storage. DB_MODE=memory: in-process store + `/dev-upload/<key>` URLs (dev server).
// Otherwise: private S3 bucket DOCS_BUCKET with 5-minute presigned URLs.
export const URL_TTL_SECONDS = 300;

/** In-memory objects for dev/tests: key -> { contentType, body: Buffer }. */
export const devObjects = new Map();

const isMemory = () => process.env.DB_MODE === 'memory';

let s3Promise;
async function s3() {
  if (!s3Promise) {
    s3Promise = (async () => {
      const mod = await import('@aws-sdk/client-s3');
      const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
      return { mod, getSignedUrl, client: new mod.S3Client({}) };
    })();
  }
  return s3Promise;
}
const bucket = () => process.env.DOCS_BUCKET;

export const tripDocKey = (tripId, docId) => `trips/${tripId}/${docId}`;
export const userDocKey = (sub, docId) => `users/${sub}/${docId}`;

/** Presigned PUT: returns { url, method: 'PUT', headers }. */
export async function presignUpload(key, contentType) {
  const headers = { 'Content-Type': contentType };
  if (isMemory()) return { url: `/dev-upload/${key}`, method: 'PUT', headers };
  const { mod, getSignedUrl, client } = await s3();
  const url = await getSignedUrl(client, new mod.PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: contentType }), { expiresIn: URL_TTL_SECONDS });
  return { url, method: 'PUT', headers };
}

/** Presigned GET (5 min). */
export async function presignDownload(key, filename) {
  if (isMemory()) return `/dev-upload/${key}`;
  const { mod, getSignedUrl, client } = await s3();
  const safe = String(filename || 'document').replace(/[^\w .-]/g, '_').slice(0, 100);
  return getSignedUrl(client, new mod.GetObjectCommand({
    Bucket: bucket(), Key: key, ResponseContentDisposition: `inline; filename="${safe}"`,
  }), { expiresIn: URL_TTL_SECONDS });
}

/** Size in bytes of a stored object, or null when it doesn't exist. */
export async function objectSize(key) {
  if (isMemory()) { const o = devObjects.get(key); return o ? o.body.length : null; }
  const { mod, client } = await s3();
  try {
    const r = await client.send(new mod.HeadObjectCommand({ Bucket: bucket(), Key: key }));
    return Number(r.ContentLength ?? 0);
  } catch (e) {
    if (e?.name === 'NotFound' || e?.$metadata?.httpStatusCode === 404) return null;
    throw e;
  }
}

export async function deleteObject(key) {
  if (isMemory()) { devObjects.delete(key); return; }
  const { mod, client } = await s3();
  await client.send(new mod.DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}

/** Deletes every object under a prefix (e.g. `trips/<id>/`). */
export async function deletePrefix(prefix) {
  if (!prefix.endsWith('/')) throw new Error('prefix must end with /');
  if (isMemory()) { for (const k of [...devObjects.keys()]) if (k.startsWith(prefix)) devObjects.delete(k); return; }
  const { mod, client } = await s3();
  let ContinuationToken;
  do {
    const r = await client.send(new mod.ListObjectsV2Command({ Bucket: bucket(), Prefix: prefix, ContinuationToken }));
    const objs = (r.Contents ?? []).map((o) => ({ Key: o.Key }));
    if (objs.length) await client.send(new mod.DeleteObjectsCommand({ Bucket: bucket(), Delete: { Objects: objs, Quiet: true } }));
    ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (ContinuationToken);
}
