const { db } = require('./pool');
const fs = require('fs');
const path = require('path');

const schemaPath = path.join(__dirname, 'schema.sql');
const sql = fs.readFileSync(schemaPath, 'utf8');

db.exec(sql);

const profileColumns = [
  'phone TEXT NULL',
  'department TEXT NULL',
  'gpa REAL NULL',
  'enrollment_year INTEGER NULL',
  'home_address TEXT NULL',
  'updated_at TEXT NULL',
];
for (const col of profileColumns) {
  try {
    db.exec(`ALTER TABLE users ADD COLUMN ${col}`);
  } catch (e) {
    if (!e.message.includes('duplicate column')) throw e;
  }
}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS user_roles (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY (user_id, role))`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles(user_id)`);
  const users = db.prepare('SELECT id, role FROM users').all();
  for (const u of users) {
    const inRole = db.prepare('SELECT 1 FROM user_roles WHERE user_id = ?').get(u.id);
    if (!inRole) db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, ?)').run(u.id, u.role);
  }
} catch (e) {}

console.log('Migration completed.');
