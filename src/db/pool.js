const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const config = require('../config');

const dbPath = config.db.path;
const dir = path.dirname(dbPath);
if (!fs.existsSync(dir)) {
  fs.mkdirSync(dir, { recursive: true });
}

const db = new Database(dbPath);

db.pragma('foreign_keys = ON');

function query(sql, params = []) {
  try {
    const stmt = db.prepare(sql);
    const rows = stmt.all(...params);
    return Promise.resolve({ rows });
  } catch (err) {
    return Promise.reject(err);
  }
}

function run(sql, params = []) {
  try {
    const stmt = db.prepare(sql);
    const info = stmt.run(...params);
    return Promise.resolve({
      lastInsertRowid: info.lastInsertRowid,
      changes: info.changes,
    });
  } catch (err) {
    return Promise.reject(err);
  }
}

module.exports = { pool: { query, run }, db };
