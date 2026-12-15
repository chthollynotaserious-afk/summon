'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {homedir} = require('node:os');
const {createHash} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');

const root = process.env.SUMMON_ROOM_HOME || path.join(homedir(), '.summon', 'rooms');
const hash = data => createHash('sha256').update(data).digest('hex');
function check(ok, message = 'invalid request') {
  if (!ok) throw Error(message);
}

// All readers and writers (MCP, CLI, restricted workers) share one local ledger.
// Keep callbacks synchronous and never hold a transaction over provider I/O.
function tx(fn, readOnly = false) {
  if (!readOnly) fs.mkdirSync(root, {recursive:true, mode:0o700});
  const db = new DatabaseSync(path.join(root, 'room.sqlite'), {readOnly});
  try {
    db.exec('PRAGMA busy_timeout=5000');
    if (readOnly) db.exec('BEGIN');
    else db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS records(k TEXT PRIMARY KEY,v TEXT)');
    const select = db.prepare('SELECT v FROM records WHERE k=?');
    const get = k => JSON.parse(select.get(k)?.v || 'null');
    const put = (k,v) => db.prepare('INSERT OR REPLACE INTO records VALUES(?,?)').run(k, JSON.stringify(v));
    const del = k => db.prepare('DELETE FROM records WHERE k=?').run(k);
    const value = fn(get,put,del,db);
    check(!value?.then, 'async transaction');
    db.exec('COMMIT');
    return value;
  } finally { db.close(); }
}
module.exports = {root,hash,check,tx};
