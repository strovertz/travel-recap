/**
 * Data layer for the single-table DynamoDB design (CONTRACT.md).
 *
 * Backend is chosen by env DB_MODE: "dynamo" (default; uses TABLE_NAME) or "memory"
 * (in-process Map, for dev server and tests). Both expose the same async interface.
 *
 * Exports (all async unless noted):
 *   get(key)                         -> item | null            key = { PK, SK }
 *   batchGet(keys)                   -> item[] (missing ones omitted, any order)
 *   put(item, { ifNotExists })       -> item                   ifNotExists: fail if PK+SK exists
 *   putIfNotExists(item)             -> boolean                true = written, false = already existed
 *   del(key, { ifExists })           -> void
 *   query({ index, pk, skBeginsWith, skBetween:[lo,hi], forward=true, limit })
 *                                    -> item[]                 index: undefined (table) | 'GSI1' | 'GSI2'
 *                                                              pk/sk refer to that index's key attrs
 *   transactWrite(ops)               -> void   ops: [{ put: item, ifNotExists? } | { delete: key, ifExists? }]
 *                                                atomic; max 100 ops; throws ConditionFailedError
 *   batchWrite({ puts = [], deletes = [] }) -> void  non-atomic bulk write (chunked by 25)
 *   update(key, fields)              -> full updated item; SETs only the given top-level fields
 *                                    (item must exist, else ConditionFailedError). Use instead of put
 *                                    when other writers may touch other fields (e.g. profile.storageBytes)
 *   increment(key, field, delta, { max }) -> new value (number); item must exist;
 *                                    when max is given, fails with ConditionFailedError if result > max
 *   ConditionFailedError (class)     thrown when a condition (ifNotExists/ifExists/max) fails
 *   isConditionFailed(err)  (sync)   -> boolean
 *   resetMemory()           (sync)   clears the memory store (tests)
 *   memoryItems()           (sync)   -> item[] snapshot of the memory store (tests)
 *   dbMode()                (sync)   -> 'memory' | 'dynamo'
 *
 * Items are plain objects with PK/SK, optional GSI1PK/GSI1SK/GSI2PK/GSI2SK, `ttl` and `type`.
 * Key builders live in ./keys.mjs.
 */

export class ConditionFailedError extends Error {
  constructor(message = 'Condition failed') { super(message); this.name = 'ConditionFailedError'; }
}
export const isConditionFailed = (e) => e instanceof ConditionFailedError;

export const dbMode = () => (process.env.DB_MODE === 'memory' ? 'memory' : 'dynamo');

const INDEX_ATTRS = { undefined: ['PK', 'SK'], GSI1: ['GSI1PK', 'GSI1SK'], GSI2: ['GSI2PK', 'GSI2SK'] };
function indexAttrs(index) {
  const a = INDEX_ATTRS[index];
  if (!a) throw new Error(`Unknown index ${index}`);
  return a;
}

/* ------------------------------------------------------------------ memory */

const store = new Map();
const mk = (PK, SK) => `${PK}\u0000${SK}`;
const clone = (v) => (v === undefined ? v : structuredClone(v));
const dropUndefined = (item) => {
  const o = {};
  for (const [k, v] of Object.entries(item)) if (v !== undefined) o[k] = v;
  return o;
};

const memory = {
  async get({ PK, SK }) { return clone(store.get(mk(PK, SK)) ?? null); },
  async batchGet(keys) {
    return keys.map((k) => store.get(mk(k.PK, k.SK))).filter(Boolean).map(clone);
  },
  async put(item, { ifNotExists = false } = {}) {
    const k = mk(item.PK, item.SK);
    if (ifNotExists && store.has(k)) throw new ConditionFailedError();
    store.set(k, clone(dropUndefined(item)));
    return item;
  },
  async del({ PK, SK }, { ifExists = false } = {}) {
    const k = mk(PK, SK);
    if (ifExists && !store.has(k)) throw new ConditionFailedError();
    store.delete(k);
  },
  async query({ index, pk, skBeginsWith, skBetween, forward = true, limit } = {}) {
    const [pa, sa] = indexAttrs(index);
    let rows = [];
    for (const it of store.values()) {
      if (it[pa] !== pk || it[sa] === undefined) continue;
      const sk = it[sa];
      if (skBeginsWith !== undefined && !sk.startsWith(skBeginsWith)) continue;
      if (skBetween && (sk < skBetween[0] || sk > skBetween[1])) continue;
      rows.push(it);
    }
    rows.sort((a, b) => (a[sa] < b[sa] ? -1 : a[sa] > b[sa] ? 1 : 0));
    if (!forward) rows.reverse();
    if (limit) rows = rows.slice(0, limit);
    return rows.map(clone);
  },
  async transactWrite(ops) {
    if (ops.length > 100) throw new Error('transactWrite: too many operations');
    const seen = new Set();
    for (const op of ops) {
      const key = op.put ? op.put : op.delete;
      const k = mk(key.PK, key.SK);
      if (seen.has(k)) throw new Error('transactWrite: duplicate key in transaction');
      seen.add(k);
      if (op.put && op.ifNotExists && store.has(k)) throw new ConditionFailedError();
      if (op.delete && op.ifExists && !store.has(k)) throw new ConditionFailedError();
    }
    for (const op of ops) {
      if (op.put) store.set(mk(op.put.PK, op.put.SK), clone(dropUndefined(op.put)));
      else store.delete(mk(op.delete.PK, op.delete.SK));
    }
  },
  async batchWrite({ puts = [], deletes = [] } = {}) {
    for (const it of puts) store.set(mk(it.PK, it.SK), clone(dropUndefined(it)));
    for (const k of deletes) store.delete(mk(k.PK, k.SK));
  },
  async update({ PK, SK }, fields) {
    const it = store.get(mk(PK, SK));
    if (!it) throw new ConditionFailedError('Item does not exist');
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) it[k] = clone(v);
    return clone(it);
  },
  async increment({ PK, SK }, field, delta, { max } = {}) {
    const it = store.get(mk(PK, SK));
    if (!it) throw new ConditionFailedError('Item does not exist');
    const next = (Number(it[field]) || 0) + delta;
    if (max !== undefined && delta > 0 && next > max) throw new ConditionFailedError('Limit exceeded');
    it[field] = next;
    return next;
  },
};

export function resetMemory() { store.clear(); }
export function memoryItems() { return [...store.values()].map(clone); }

/* ------------------------------------------------------------------ dynamo */

let docClientPromise;
async function client() {
  if (!docClientPromise) {
    docClientPromise = (async () => {
      const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
      const lib = await import('@aws-sdk/lib-dynamodb');
      const doc = lib.DynamoDBDocumentClient.from(new DynamoDBClient({}), {
        marshallOptions: { removeUndefinedValues: true },
      });
      return { doc, lib };
    })();
  }
  return docClientPromise;
}
const table = () => {
  const t = process.env.TABLE_NAME;
  if (!t) throw new Error('TABLE_NAME not set');
  return t;
};
const isAwsCondFail = (e) =>
  e?.name === 'ConditionalCheckFailedException' ||
  (e?.name === 'TransactionCanceledException' &&
    (e.CancellationReasons || []).some((r) => r?.Code === 'ConditionalCheckFailed'));
async function wrap(fn) {
  try { return await fn(); } catch (e) {
    if (isAwsCondFail(e)) throw new ConditionFailedError();
    throw e;
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

const dynamo = {
  async get({ PK, SK }) {
    const { doc, lib } = await client();
    const r = await doc.send(new lib.GetCommand({ TableName: table(), Key: { PK, SK } }));
    return r.Item ?? null;
  },
  async batchGet(keys) {
    if (!keys.length) return [];
    const { doc, lib } = await client();
    const uniq = [...new Map(keys.map((k) => [mk(k.PK, k.SK), { PK: k.PK, SK: k.SK }])).values()];
    const out = [];
    for (const part of chunk(uniq, 100)) {
      let req = { [table()]: { Keys: part } };
      for (let attempt = 0; req && Object.keys(req).length; attempt++) {
        const r = await doc.send(new lib.BatchGetCommand({ RequestItems: req }));
        out.push(...(r.Responses?.[table()] ?? []));
        req = r.UnprocessedKeys && Object.keys(r.UnprocessedKeys).length ? r.UnprocessedKeys : null;
        if (req) { if (attempt > 8) throw new Error('batchGet: unprocessed keys'); await sleep(50 * 2 ** attempt); }
      }
    }
    return out;
  },
  async put(item, { ifNotExists = false } = {}) {
    const { doc, lib } = await client();
    await wrap(() => doc.send(new lib.PutCommand({
      TableName: table(), Item: item,
      ...(ifNotExists ? { ConditionExpression: 'attribute_not_exists(PK)' } : {}),
    })));
    return item;
  },
  async del({ PK, SK }, { ifExists = false } = {}) {
    const { doc, lib } = await client();
    await wrap(() => doc.send(new lib.DeleteCommand({
      TableName: table(), Key: { PK, SK },
      ...(ifExists ? { ConditionExpression: 'attribute_exists(PK)' } : {}),
    })));
  },
  async query({ index, pk, skBeginsWith, skBetween, forward = true, limit } = {}) {
    const { doc, lib } = await client();
    const [pa, sa] = indexAttrs(index);
    const names = { '#p': pa };
    const values = { ':p': pk };
    let cond = '#p = :p';
    if (skBeginsWith !== undefined) { names['#s'] = sa; values[':s'] = skBeginsWith; cond += ' AND begins_with(#s, :s)'; }
    else if (skBetween) { names['#s'] = sa; values[':lo'] = skBetween[0]; values[':hi'] = skBetween[1]; cond += ' AND #s BETWEEN :lo AND :hi'; }
    const out = [];
    let ExclusiveStartKey;
    do {
      const r = await doc.send(new lib.QueryCommand({
        TableName: table(), IndexName: index, KeyConditionExpression: cond,
        ExpressionAttributeNames: names, ExpressionAttributeValues: values,
        ScanIndexForward: forward, ExclusiveStartKey,
        ...(limit ? { Limit: limit - out.length } : {}),
      }));
      out.push(...(r.Items ?? []));
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey && (!limit || out.length < limit));
    return out;
  },
  async transactWrite(ops) {
    if (!ops.length) return;
    if (ops.length > 100) throw new Error('transactWrite: too many operations');
    const { doc, lib } = await client();
    const TransactItems = ops.map((op) => op.put
      ? { Put: { TableName: table(), Item: op.put, ...(op.ifNotExists ? { ConditionExpression: 'attribute_not_exists(PK)' } : {}) } }
      : { Delete: { TableName: table(), Key: { PK: op.delete.PK, SK: op.delete.SK }, ...(op.ifExists ? { ConditionExpression: 'attribute_exists(PK)' } : {}) } });
    await wrap(() => doc.send(new lib.TransactWriteCommand({ TransactItems })));
  },
  async batchWrite({ puts = [], deletes = [] } = {}) {
    const { doc, lib } = await client();
    const reqs = [
      ...puts.map((Item) => ({ PutRequest: { Item } })),
      ...deletes.map((k) => ({ DeleteRequest: { Key: { PK: k.PK, SK: k.SK } } })),
    ];
    for (const part of chunk(reqs, 25)) {
      let req = { [table()]: part };
      for (let attempt = 0; req; attempt++) {
        const r = await doc.send(new lib.BatchWriteCommand({ RequestItems: req }));
        req = r.UnprocessedItems && Object.keys(r.UnprocessedItems).length ? r.UnprocessedItems : null;
        if (req) { if (attempt > 8) throw new Error('batchWrite: unprocessed items'); await sleep(50 * 2 ** attempt); }
      }
    }
  },
  async update({ PK, SK }, fields) {
    const { doc, lib } = await client();
    const entries = Object.entries(fields).filter(([k, v]) => v !== undefined && !['PK', 'SK'].includes(k));
    if (!entries.length) return this.get({ PK, SK });
    const names = {}; const values = {};
    const sets = entries.map(([k, v], i) => { names[`#f${i}`] = k; values[`:v${i}`] = v; return `#f${i} = :v${i}`; });
    const r = await wrap(() => doc.send(new lib.UpdateCommand({
      TableName: table(), Key: { PK, SK },
      UpdateExpression: `SET ${sets.join(', ')}`, ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeNames: names, ExpressionAttributeValues: values, ReturnValues: 'ALL_NEW',
    })));
    return r.Attributes;
  },
  async increment({ PK, SK }, field, delta, { max } = {}) {
    const { doc, lib } = await client();
    const values = { ':d': delta };
    let cond = 'attribute_exists(PK)';
    if (max !== undefined && delta > 0) {
      values[':lim'] = max - delta;
      cond += ' AND (attribute_not_exists(#f) OR #f <= :lim)';
    }
    const r = await wrap(() => doc.send(new lib.UpdateCommand({
      TableName: table(), Key: { PK, SK },
      UpdateExpression: 'ADD #f :d', ConditionExpression: cond,
      ExpressionAttributeNames: { '#f': field }, ExpressionAttributeValues: values,
      ReturnValues: 'UPDATED_NEW',
    })));
    return r.Attributes?.[field];
  },
};

/* ------------------------------------------------------------------ facade */

const impl = () => (dbMode() === 'memory' ? memory : dynamo);

export const get = (key) => impl().get(key);
export const batchGet = (keys) => impl().batchGet(keys);
export const put = (item, opts) => impl().put(item, opts);
export const del = (key, opts) => impl().del(key, opts);
export const query = (q) => impl().query(q);
export const transactWrite = (ops) => impl().transactWrite(ops);
export const batchWrite = (w) => impl().batchWrite(w);
export const update = (key, fields) => impl().update(key, fields);
export const increment = (key, field, delta, opts) => impl().increment(key, field, delta, opts);

export async function putIfNotExists(item) {
  try { await put(item, { ifNotExists: true }); return true; } catch (e) {
    if (isConditionFailed(e)) return false;
    throw e;
  }
}
