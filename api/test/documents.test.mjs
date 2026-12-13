import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { call, reset, U, setupTrip, devObjects, db } from './helpers.mjs';

// helpers.mjs sets MAX_DOC_BYTES=1000 and MAX_USER_BYTES=2500.
let id;
beforeEach(async () => { reset(); id = await setupTrip(); });

const meta = (o = {}) => ({ kind: 'passport', title: 'Passaporte', contentType: 'application/pdf', size: 500, ...o });
const upload = (key, n) => devObjects.set(key, { contentType: 'application/pdf', body: Buffer.alloc(n) });
const storage = async (tok) => (await call(tok, 'GET', '/me')).body.storageBytes;

test('trip document lifecycle: create, upload, mark uploaded, download, delete', async () => {
  const r = await call(U.bruno, 'POST', `/trips/${id}/documents`, meta({ expiresAt: '2027-03-31' }));
  assert.equal(r.status, 201);
  const { document: doc, upload: up } = r.body;
  assert.equal(doc.scope, 'trip');
  assert.equal(doc.tripId, id);
  assert.equal(doc.ownerSub, 'u2');
  assert.equal(doc.visibility, 'trip');
  assert.equal(doc.uploaded, false);
  assert.deepEqual(up, { url: `/dev-upload/trips/${id}/${doc.id}`, method: 'PUT', headers: { 'Content-Type': 'application/pdf' } });
  const item = await db.get({ PK: `TRIP#${id}`, SK: `DOC#${doc.id}` });
  assert.equal(item.GSI2PK, 'DAY#2027-03-01');
  assert.equal(await storage(U.bruno), 500);

  assert.equal((await call(U.carla, 'GET', `/trips/${id}/documents/${doc.id}/download`)).status, 409, 'not uploaded yet');
  assert.equal((await call(U.bruno, 'PUT', `/trips/${id}/documents/${doc.id}`, { uploaded: true })).status, 409, 'object missing');
  upload(`trips/${id}/${doc.id}`, 400);
  const u = await call(U.bruno, 'PUT', `/trips/${id}/documents/${doc.id}`, { uploaded: true, expiresAt: null });
  assert.equal(u.status, 200);
  assert.equal(u.body.uploaded, true);
  assert.equal(u.body.size, 400, 'size corrected to actual');
  assert.equal(await storage(U.bruno), 400);
  assert.equal((await db.get({ PK: `TRIP#${id}`, SK: `DOC#${doc.id}` })).GSI2PK, undefined, 'GSI2 removed without expiry');

  const dl = await call(U.carla, 'GET', `/trips/${id}/documents/${doc.id}/download`);
  assert.equal(dl.status, 200);
  assert.equal(dl.body.url, `/dev-upload/trips/${id}/${doc.id}`);
  assert.equal((await call(U.carla, 'GET', `/trips/${id}`)).body.documents.length, 1);

  assert.equal((await call(U.carla, 'DELETE', `/trips/${id}/documents/${doc.id}`)).status, 403);
  assert.equal((await call(U.ana, 'DELETE', `/trips/${id}/documents/${doc.id}`)).status, 204, 'trip owner can delete');
  assert.equal(devObjects.size, 0);
  assert.equal(await storage(U.bruno), 0);
});

test('type, size and quota checks', async () => {
  assert.equal((await call(U.carla, 'POST', `/trips/${id}/documents`, meta())).status, 403, 'viewer cannot upload');
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/documents`, meta({ contentType: 'text/html' }))).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/documents`, meta({ kind: 'selfie' }))).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/documents`, meta({ size: 0 }))).status, 400);
  assert.equal((await call(U.ana, 'POST', `/trips/${id}/documents`, meta({ size: 1.5 }))).status, 400);
  const big = await call(U.ana, 'POST', `/trips/${id}/documents`, meta({ size: 1001 }));
  assert.equal(big.status, 413);
  assert.equal(big.body.error.code, 'too_large');
  for (let i = 0; i < 2; i++) assert.equal((await call(U.ana, 'POST', `/trips/${id}/documents`, meta({ size: 1000 }))).status, 201);
  assert.equal((await call(U.ana, 'POST', '/me/documents', meta({ size: 600 }))).status, 413, 'quota counts trip + personal docs');
  assert.equal((await call(U.ana, 'POST', '/me/documents', meta({ size: 500 }))).status, 201);
  assert.equal(await storage(U.ana), 2500);
});

test('uploaded file larger than declared is rejected and removed', async () => {
  const r = await call(U.ana, 'POST', `/trips/${id}/documents`, meta({ size: 100 }));
  upload(`trips/${id}/${r.body.document.id}`, 900);
  const u = await call(U.ana, 'PUT', `/trips/${id}/documents/${r.body.document.id}`, { uploaded: true });
  assert.equal(u.status, 413);
  assert.equal(devObjects.size, 0);
});

test('private documents are only visible to their owner', async () => {
  const r = await call(U.bruno, 'POST', `/trips/${id}/documents`, meta({ visibility: 'private' }));
  const docId = r.body.document.id;
  upload(`trips/${id}/${docId}`, 500);
  await call(U.bruno, 'PUT', `/trips/${id}/documents/${docId}`, { uploaded: true });
  assert.equal((await call(U.bruno, 'GET', `/trips/${id}`)).body.documents.length, 1);
  assert.equal((await call(U.carla, 'GET', `/trips/${id}`)).body.documents.length, 0);
  assert.equal((await call(U.ana, 'GET', `/trips/${id}`)).body.documents.length, 0);
  assert.equal((await call(U.carla, 'GET', `/trips/${id}/documents/${docId}/download`)).status, 404);
  assert.equal((await call(U.ana, 'GET', `/trips/${id}/documents/${docId}/download`)).status, 404, 'even the trip owner');
  assert.equal((await call(U.bruno, 'GET', `/trips/${id}/documents/${docId}/download`)).status, 200);
  assert.equal((await call(U.ana, 'PUT', `/trips/${id}/documents/${docId}`, { visibility: 'trip' })).status, 403, 'only the doc owner changes visibility');
  assert.equal((await call(U.carla, 'PUT', `/trips/${id}/documents/${docId}`, { title: 'x' })).status, 404);
  assert.equal((await call(U.bruno, 'PUT', `/trips/${id}/documents/${docId}`, { visibility: 'trip' })).body.visibility, 'trip');
  assert.equal((await call(U.carla, 'GET', `/trips/${id}/documents/${docId}/download`)).status, 200);
});

test('personal documents', async () => {
  const r = await call(U.ana, 'POST', '/me/documents', meta({ visibility: 'trip', expiresAt: '2027-01-15' }));
  assert.equal(r.status, 201);
  const doc = r.body.document;
  assert.equal(doc.scope, 'user');
  assert.equal(doc.tripId, null);
  assert.equal(doc.visibility, 'private', 'personal docs are always private');
  assert.equal(r.body.upload.url, `/dev-upload/users/u1/${doc.id}`);
  assert.equal((await db.get({ PK: 'USER#u1', SK: `DOC#${doc.id}` })).GSI2SK, `USER#u1#DOC#${doc.id}`);
  assert.equal((await call(U.ana, 'GET', '/me/documents')).body.length, 1);
  assert.equal((await call(U.bruno, 'GET', '/me/documents')).body.length, 0);
  assert.equal((await call(U.bruno, 'GET', `/me/documents/${doc.id}/download`)).status, 404);
  upload(`users/u1/${doc.id}`, 500);
  assert.equal((await call(U.ana, 'PUT', `/me/documents/${doc.id}`, { uploaded: true, title: 'Novo' })).body.title, 'Novo');
  assert.equal((await call(U.ana, 'GET', `/me/documents/${doc.id}/download`)).body.url, `/dev-upload/users/u1/${doc.id}`);
  assert.equal((await call(U.ana, 'DELETE', `/me/documents/${doc.id}`)).status, 204);
  assert.equal(await storage(U.ana), 0);
  assert.equal((await call(U.ana, 'DELETE', `/me/documents/${doc.id}`)).status, 404);
});
