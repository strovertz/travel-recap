// Documents: trip documents (/trips/{id}/documents) and personal ones (/me/documents).
import * as db from '../lib/db.mjs';
import { tripDocKeys, userDocKeys, tripPK, userPK } from '../lib/keys.mjs';
import { validate, t, LIMITS } from '../lib/validate.mjs';
import { conflict, forbidden, notFound, tooLarge, badRequest } from '../lib/errors.mjs';
import { newId, isId } from '../lib/ids.mjs';
import { requireTripRole } from '../lib/access.mjs';
import { presignUpload, presignDownload, objectSize, deleteObject } from '../lib/storage.mjs';
import { maxDocBytes, reserveStorage, releaseStorage, deleteDocument, docObjectKey } from '../lib/tripdata.mjs';
import { ensureProfile } from './me.mjs';

export const CONTENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const KINDS = ['passport', 'visa', 'insurance', 'booking', 'ticket', 'other'];

const createSchema = {
  kind: t.enum(KINDS, { required: true }),
  title: t.str({ required: true }),
  expiresAt: t.date({ nullable: true }),
  visibility: t.enum(['private', 'trip'], { default: 'trip' }),
  contentType: t.enum(CONTENT_TYPES, { required: true }),
  size: t.int({ required: true, min: 1 }),
};
const updateSchema = {
  kind: t.enum(KINDS, { required: true }),
  title: t.str({ required: true }),
  expiresAt: t.date({ nullable: true }),
  visibility: t.enum(['private', 'trip'], { required: true }),
  uploaded: t.bool(),
};

const publicDoc = (d) => {
  const { id, scope, tripId, ownerSub, kind, title, expiresAt, visibility, contentType, size, uploaded, createdAt } = d;
  return { id, scope, tripId: tripId ?? null, ownerSub, kind, title, expiresAt: expiresAt ?? null, visibility, contentType, size, uploaded: !!uploaded, createdAt };
};

/** Recomputes PK/SK/GSI2 for a document item (GSI2 only when it expires). */
function withKeys(doc) {
  const { GSI2PK, GSI2SK, ...rest } = doc;
  const keys = doc.scope === 'trip' ? tripDocKeys(doc.tripId, doc.id, doc.expiresAt) : userDocKeys(doc.ownerSub, doc.id, doc.expiresAt);
  return { ...rest, ...keys };
}

async function create(identity, body, { scope, tripId }) {
  if (body && typeof body === 'object' && typeof body.size === 'number' && body.size > maxDocBytes()) throw tooLarge(`File must be at most ${maxDocBytes()} bytes`);
  const v = validate(createSchema, body ?? {});
  if (scope === 'user') v.visibility = 'private';
  const pk = scope === 'trip' ? tripPK(tripId) : userPK(identity.sub);
  const count = (await db.query({ pk, skBeginsWith: 'DOC#' })).length;
  if (count >= LIMITS.itemsPerTrip) throw conflict('Too many documents');
  await ensureProfile(identity);
  await reserveStorage(identity.sub, v.size);
  const id = newId();
  const now = new Date().toISOString();
  const doc = withKeys({
    type: 'document', id, scope, tripId: scope === 'trip' ? tripId : null, ownerSub: identity.sub,
    kind: v.kind, title: v.title, expiresAt: v.expiresAt, visibility: v.visibility,
    contentType: v.contentType, size: v.size, uploaded: false, createdAt: now, updatedAt: now,
  });
  try {
    await db.put(doc, { ifNotExists: true });
  } catch (e) {
    await releaseStorage(identity.sub, v.size);
    throw e;
  }
  const upload = await presignUpload(docObjectKey(doc), doc.contentType);
  return { status: 201, body: { document: publicDoc(doc), upload } };
}

async function update(identity, doc, body) {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const v = validate(updateSchema, {
    kind: doc.kind, title: doc.title, expiresAt: doc.expiresAt, visibility: doc.visibility, ...input,
  });
  if (doc.scope === 'user') v.visibility = 'private';
  if (v.visibility !== doc.visibility && doc.ownerSub !== identity.sub) throw forbidden('Only the document owner can change its visibility');
  const next = { ...doc, kind: v.kind, title: v.title, expiresAt: v.expiresAt, visibility: v.visibility, updatedAt: new Date().toISOString() };
  if (Object.hasOwn(input, 'uploaded')) {
    if (v.uploaded) {
      const key = docObjectKey(doc);
      const actual = await objectSize(key);
      if (actual === null) throw conflict('File has not been uploaded');
      if (actual > doc.size || actual > maxDocBytes()) {
        await deleteObject(key);
        await db.put(withKeys({ ...next, uploaded: false }));
        throw tooLarge('Uploaded file is larger than declared');
      }
      if (actual < doc.size) { await releaseStorage(doc.ownerSub, doc.size - actual); next.size = actual; }
      next.uploaded = true;
    } else if (doc.uploaded) {
      throw badRequest('uploaded cannot be reset');
    }
  }
  const item = withKeys(next);
  await db.put(item);
  return publicDoc(item);
}

async function download(doc) {
  if (!doc.uploaded) throw conflict('File has not been uploaded');
  return { url: await presignDownload(docObjectKey(doc), doc.title) };
}

/* ---- trip documents ---- */

async function loadTripDoc(identity, params) {
  const ctx = await requireTripRole(params.id, identity, 'viewer');
  if (!isId(params.docId)) throw notFound('Document not found');
  const doc = await db.get({ PK: tripPK(params.id), SK: `DOC#${params.docId}` });
  // Private documents of others are invisible.
  if (!doc || (doc.visibility === 'private' && doc.ownerSub !== identity.sub && ctx.role !== 'owner')) throw notFound('Document not found');
  return { ...ctx, doc };
}

const canManage = (identity, ctx) => ctx.doc.ownerSub === identity.sub || ctx.role === 'owner';

async function tripCreate({ identity, params, body }) {
  await requireTripRole(params.id, identity, 'editor');
  return create(identity, body, { scope: 'trip', tripId: params.id });
}
async function tripUpdate({ identity, params, body }) {
  const ctx = await loadTripDoc(identity, params);
  if (!canManage(identity, ctx)) throw forbidden('Only the document owner or a trip owner can edit it');
  return update(identity, ctx.doc, body);
}
async function tripDownload({ identity, params }) {
  const ctx = await loadTripDoc(identity, params);
  if (ctx.doc.visibility === 'private' && ctx.doc.ownerSub !== identity.sub) throw notFound('Document not found');
  return download(ctx.doc);
}
async function tripDelete({ identity, params }) {
  const ctx = await loadTripDoc(identity, params);
  if (!canManage(identity, ctx)) throw forbidden('Only the document owner or a trip owner can delete it');
  await deleteDocument(ctx.doc);
  return null;
}

/* ---- personal documents ---- */

async function loadUserDoc(identity, params) {
  if (!isId(params.docId)) throw notFound('Document not found');
  const doc = await db.get({ PK: userPK(identity.sub), SK: `DOC#${params.docId}` });
  if (!doc) throw notFound('Document not found');
  return doc;
}

export async function listUserDocs(sub) {
  return (await db.query({ pk: userPK(sub), skBeginsWith: 'DOC#' })).map(publicDoc).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

export function register(r) {
  r.post('/trips/:id/documents', tripCreate);
  r.put('/trips/:id/documents/:docId', tripUpdate);
  r.get('/trips/:id/documents/:docId/download', tripDownload);
  r.delete('/trips/:id/documents/:docId', tripDelete);

  r.get('/me/documents', ({ identity }) => listUserDocs(identity.sub));
  r.post('/me/documents', ({ identity, body }) => create(identity, body, { scope: 'user' }));
  r.put('/me/documents/:docId', async ({ identity, params, body }) => update(identity, await loadUserDoc(identity, params), body));
  r.get('/me/documents/:docId/download', async ({ identity, params }) => download(await loadUserDoc(identity, params)));
  r.delete('/me/documents/:docId', async ({ identity, params }) => { await deleteDocument(await loadUserDoc(identity, params)); return null; });
}
