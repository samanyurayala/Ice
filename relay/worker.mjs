const HOST = 'host';
const LIFETIME = 180;
const MAX_ITEMS = 256;
const MAX_BODY = 512 * 1024;
const MAX_FRAME = 64 * 1024;
const MAX_MEMBERS = 80;
const MAX_ROOMS = 128;
const MAX_INBOX = 384;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const utf8 = new TextEncoder();

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function response(origin, status, value) {
  const headers = {
    'Content-Type':'application/json', 'Cache-Control':'no-store', Vary:'Origin',
    'Access-Control-Allow-Methods':'POST, OPTIONS', 'Access-Control-Allow-Headers':'Content-Type',
    'Access-Control-Max-Age':'86400',
  };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  if (status === 429) headers['Retry-After'] = '1';
  return new Response(value == null ? null : JSON.stringify(value), {status, headers});
}

function allowedOrigin(origin) {
  if (!origin || origin === 'https://samanyurayala.github.io') return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
}

async function readBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new RequestError(413, 'Request too large');
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, 'Missing body');
  const decoder = new TextDecoder();
  let length = 0, text = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BODY) {
      await reader.cancel();
      throw new RequestError(413, 'Request too large');
    }
    text += decoder.decode(value, {stream:true});
  }
  try {
    const body = JSON.parse(text + decoder.decode());
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {}
  throw new RequestError(400, 'Invalid JSON');
}

async function tokenHash(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/i.test(token)) throw new RequestError(400, 'Invalid token');
  const hash = await crypto.subtle.digest('SHA-256', utf8.encode(token));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

function validGuest(id) { return typeof id === 'string' && UUID.test(id); }
function integer(n) { return Number.isSafeInteger(n) && n >= 0; }

async function host(db, code, hash, now) {
  const instance = crypto.randomUUID();
  const q = (sql,...args) => db.prepare(sql).bind(...args);
  const rows = await db.batch([
    q('DELETE FROM relay_rooms WHERE code=? AND host_seen<=?',code,now-LIFETIME),
    q('DELETE FROM relay_rooms WHERE code IN (SELECT code FROM relay_rooms WHERE host_seen<=? ORDER BY host_seen LIMIT 4)',now-LIFETIME),
    q(`INSERT INTO relay_rooms(code,instance,host_hash,host_seen) SELECT ?,?,?,?
      WHERE EXISTS(SELECT 1 FROM relay_rooms WHERE code=?) OR NOT EXISTS(SELECT 1 FROM relay_rooms LIMIT 1 OFFSET ?)
      ON CONFLICT(code) DO UPDATE SET host_seen=excluded.host_seen WHERE relay_rooms.host_hash=excluded.host_hash`,code,instance,hash,now,code,MAX_ROOMS-1),
    q("INSERT OR IGNORE INTO relay_members(instance,id,token_hash,admission,seen) SELECT instance,'host',host_hash,instance,? FROM relay_rooms WHERE code=? AND host_hash=?",now,code,hash),
    q('SELECT host_hash FROM relay_rooms WHERE code=?',code),
  ]);
  const room = rows.at(-1).results[0];
  if (!room) throw new RequestError(429, 'Relay at capacity');
  if (room.host_hash !== hash) throw new RequestError(409, 'Room code in use');
  return {ok:true};
}

async function join(db, code, id, hash, now) {
  if (!validGuest(id)) throw new RequestError(400, 'Invalid guest');
  const nonce = crypto.randomUUID();
  const q = (sql,...args) => db.prepare(sql).bind(...args);
  const rows = await db.batch([
    q(`INSERT OR IGNORE INTO relay_members(instance,id,token_hash,admission,seen)
       SELECT r.instance,?,?,?,? FROM relay_rooms r WHERE code=? AND host_seen>?
       AND (SELECT count(*) FROM relay_members m WHERE m.instance=r.instance AND m.closed IS NULL) < ?
       AND NOT EXISTS(SELECT 1 FROM relay_packets p WHERE p.instance=r.instance AND p.destination='host' LIMIT 1 OFFSET ?)`,id,hash,nonce,now,code,now-LIFETIME,MAX_MEMBERS,MAX_INBOX),
    q(`INSERT INTO relay_packets(instance,destination,source,kind)
       SELECT m.instance,'host',m.id,'open' FROM relay_rooms r JOIN relay_members m ON m.instance=r.instance
       WHERE r.code=? AND m.id=? AND m.admission=?`,code,id,nonce),
    q(`SELECT m.token_hash,m.closed FROM relay_rooms r LEFT JOIN relay_members m ON m.instance=r.instance AND m.id=?
       WHERE r.code=? AND r.host_seen>?`,id,code,now-LIFETIME),
  ]);
  const member = rows.at(-1).results[0];
  if (!member) throw new RequestError(404, 'Room unavailable');
  if (member.token_hash == null) throw new RequestError(429, 'Room is busy');
  if (member.token_hash !== hash || member.closed != null) throw new RequestError(409, 'Guest unavailable');
  return {ok:true};
}

// Group each sender's consecutive frame stream by destination so polling frequency,
// rather than the simulation tick rate, determines the number of database rows.
function frames(id, body) {
  if (!integer(body.after) || !integer(body.batch) || !Array.isArray(body.items) ||
      body.items.length > MAX_ITEMS || (body.items.length && !body.batch)) throw new RequestError(400, 'Invalid batch');
  const packets = new Map(), close = new Set();
  for (const item of body.items) {
    if (!item || (id === HOST ? !validGuest(item.to) : item.to !== HOST)) throw new RequestError(400, 'Invalid destination');
    if (id === HOST && item.data === null) { close.add(item.to); continue; }
    if (close.has(item.to) || !item.data || typeof item.data !== 'object' || Array.isArray(item.data)) throw new RequestError(400, 'Invalid frame');
    if (utf8.encode(JSON.stringify(item.data)).length > MAX_FRAME) throw new RequestError(413, 'Frame too large');
    if (!packets.has(item.to)) packets.set(item.to, []);
    packets.get(item.to).push(item.data);
  }
  return {packets:JSON.stringify(Array.from(packets, ([to,data]) => ({to,data}))), close:JSON.stringify([...close])};
}

async function admitSync(db, code, id, hash, now) {
  const row = await db.prepare(`UPDATE relay_members SET seen=?, rate_second=?,
      rate_count=CASE WHEN rate_second=? THEN rate_count+1 ELSE 1 END
    WHERE instance=(SELECT instance FROM relay_rooms WHERE code=? AND host_seen>?) AND id=? AND token_hash=?
      AND (seen>? OR id='host') AND (rate_second<>? OR rate_count<30)
    RETURNING instance,closed,last_batch,rate_count`).bind(now,now,now,code,now-LIFETIME,id,hash,now-LIFETIME,now).first();
  if (row) return row;
  const existing = await db.prepare(`SELECT m.token_hash,m.seen FROM relay_rooms r JOIN relay_members m ON m.instance=r.instance
    WHERE r.code=? AND r.host_seen>? AND m.id=?`).bind(code,now-LIFETIME,id).first();
  if (!existing || existing.seen<=now-LIFETIME) throw new RequestError(410, 'Connection closed');
  if (existing.token_hash !== hash) throw new RequestError(403, 'Connection refused');
  throw new RequestError(429, 'Try again shortly');
}

function unpack(rows, after) {
  const events = [];
  let bytes = 0;
  for (const row of rows) {
    const data = row.kind === 'data' ? JSON.parse(row.body) : [null];
    for (let i=0; i<data.length; i++) {
      const seq = row.seq * MAX_ITEMS + i;
      if (seq <= after) continue;
      const event = {seq,from:row.source,kind:row.kind};
      if (row.kind === 'data') event.data = data[i];
      const size = utf8.encode(JSON.stringify(event)).length;
      if (events.length >= 128 || bytes + size > MAX_BODY) return {events,more:true};
      events.push(event);
      bytes += size;
    }
  }
  return {events,more:rows.length === 8};
}

async function sync(db, code, id, hash, now, body) {
  const {packets,close} = frames(id, body);
  const member = await admitSync(db, code, id, hash, now);
  const instance = member.instance;
  const batch = body.batch;
  const statements = [];
  const q = (sql,...args) => db.prepare(sql).bind(...args);
  if (body.items.length && batch > member.last_batch+1) throw new RequestError(409, 'Batch sequence gap');
  const cursor = Math.floor(body.after/MAX_ITEMS);
  const offset = body.after%MAX_ITEMS;
  if (cursor) {
    statements.push(q(`DELETE FROM relay_packets WHERE instance=? AND destination=? AND
      (seq<? OR (seq=? AND (kind<>'data' OR json_array_length(body)<=?)))`,instance,id,cursor,cursor,offset+1));
  }
  if (id === HOST && member.rate_count === 1) {
    statements.push(q('UPDATE relay_rooms SET host_seen=? WHERE instance=?',now,instance));
    // A suspended receiver must not hold every other skater's outbound stream.
    const stale = `instance=? AND id<>'host' AND closed IS NULL AND
      (seen<=? OR EXISTS(SELECT 1 FROM relay_packets p WHERE p.instance=relay_members.instance AND p.destination=relay_members.id
                          LIMIT 1 OFFSET ${MAX_INBOX}))`;
    statements.push(q(`INSERT INTO relay_packets(instance,destination,source,kind)
      SELECT instance,'host',id,'close' FROM relay_members WHERE ${stale}`,instance,now-LIFETIME));
    statements.push(q(`DELETE FROM relay_members WHERE ${stale}`,instance,now-LIFETIME));
    statements.push(q("DELETE FROM relay_members WHERE instance=? AND closed IS NOT NULL AND (closed<=? OR NOT EXISTS(SELECT 1 FROM relay_packets p WHERE p.instance=relay_members.instance AND p.destination=relay_members.id))",instance,now-LIFETIME));
  }
  if (body.items.length && member.closed == null && batch === member.last_batch+1) {
    if (id !== HOST) {
      const full = await q('SELECT 1 FROM relay_packets WHERE instance=? AND destination=? LIMIT 1 OFFSET ?',instance,HOST,MAX_INBOX).first();
      if (full) throw new RequestError(429, 'Host catching up');
    }
    // Concurrent replays share this condition inside one atomic D1 batch.
    const fresh = 'EXISTS(SELECT 1 FROM relay_members s WHERE s.instance=? AND s.id=? AND s.token_hash=? AND s.closed IS NULL AND s.last_batch=?)';
    const sender = [instance,id,hash,batch-1];
    statements.push(q(`INSERT INTO relay_packets(instance,destination,source,kind,body)
      SELECT m.instance,m.id,?,'data',json_extract(j.value,'$.data') FROM json_each(?) j
      JOIN relay_members m ON m.instance=? AND m.id=json_extract(j.value,'$.to') AND m.closed IS NULL WHERE ${fresh}`,id,packets,instance,...sender));
    if (id === HOST && close !== '[]') {
      const closing = `instance=? AND closed IS NULL AND id IN (SELECT value FROM json_each(?)) AND ${fresh}`;
      const args = [instance,close,...sender];
      statements.push(q(`INSERT INTO relay_packets(instance,destination,source,kind)
        SELECT instance,id,'host','close' FROM relay_members WHERE ${closing}`,...args));
      statements.push(q(`INSERT INTO relay_packets(instance,destination,source,kind)
        SELECT instance,'host',id,'close' FROM relay_members WHERE ${closing}`,...args));
      statements.push(q(`UPDATE relay_members SET closed=? WHERE ${closing}`,now,...args));
    }
    statements.push(q('UPDATE relay_members SET last_batch=? WHERE instance=? AND id=? AND token_hash=? AND closed IS NULL AND last_batch=?',batch,...sender));
  }
  statements.push(q(`SELECT seq,source,kind,body FROM relay_packets WHERE instance=? AND destination=? AND seq>=? ORDER BY seq LIMIT 8`,instance,id,cursor));
  const results = await db.batch(statements);
  const incoming = unpack(results.at(-1).results,body.after);
  if (member.closed != null && !incoming.events.length) throw new RequestError(410, 'Connection closed');
  return incoming;
}

async function leave(db, code, id, hash) {
  const q = (sql,...args) => db.prepare(sql).bind(...args);
  if (id === HOST) {
    await q('DELETE FROM relay_rooms WHERE code=? AND host_hash=?',code,hash).run();
  } else {
    const guest = 'instance=(SELECT instance FROM relay_rooms WHERE code=?) AND id=? AND token_hash=?';
    await db.batch([
      q(`INSERT INTO relay_packets(instance,destination,source,kind) SELECT instance,'host',id,'close' FROM relay_members WHERE ${guest} AND closed IS NULL`,code,id,hash),
      q(`DELETE FROM relay_members WHERE ${guest}`,code,id,hash),
    ]);
  }
  return {ok:true};
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (!allowedOrigin(origin)) return response(null,403,{error:'Origin refused'});
    const path = new URL(request.url).pathname;
    if (path === '/health' && request.method === 'GET') return response(origin,200,{ok:true});
    if (!['/v1/host','/v1/join','/v1/sync','/v1/leave'].includes(path)) return response(origin,404,{error:'Unknown path'});
    if (request.method === 'OPTIONS') return response(origin,204,null);
    if (request.method !== 'POST') return response(origin,405,{error:'Use POST'});
    try {
      const body = await readBody(request);
      if (typeof body.code !== 'string' || !/^[A-Z0-9]{4}$/.test(body.code)) throw new RequestError(400,'Invalid room code');
      const hash = await tokenHash(body.token);
      const db = env.DB.withSession('first-primary');
      const now = Math.floor(Date.now()/1000);
      let result;
      if (path === '/v1/host') result = await host(db,body.code,hash,now);
      else {
        if (body.id !== HOST && !validGuest(body.id)) throw new RequestError(400,'Invalid participant');
        if (path === '/v1/join') result = await join(db,body.code,body.id,hash,now);
        else if (path === '/v1/sync') result = await sync(db,body.code,body.id,hash,now,body);
        else result = await leave(db,body.code,body.id,hash);
      }
      return response(origin,200,result);
    } catch (error) {
      if (error instanceof RequestError) return response(origin,error.status,{error:error.message});
      return response(origin,503,{error:'Relay temporarily unavailable'});
    }
  },
};
