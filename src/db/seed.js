require('dotenv').config();
const bcrypt = require('bcryptjs');
const { pool } = require('./pool');

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@edudibon.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@123Secure!';
const ADMIN_NAME = process.env.ADMIN_FULL_NAME || 'System Admin';

async function seed() {
  const classes = await pool.query('SELECT id FROM classes LIMIT 1', []);
  if (classes.rows.length === 0) {
    const now = new Date().toISOString();
    await pool.run('INSERT INTO classes (name, created_at) VALUES (?, ?)', ['Class 1', now]);
    console.log('Created default class: Class 1 (id: 1)');
  }

  const adminCheck = await pool.query('SELECT id FROM users WHERE role = ? LIMIT 1', ['admin']);
  if (adminCheck.rows.length > 0) {
    console.log('Admin already exists. Skipping admin seed.');
    return;
  }
  const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
  const createdAt = new Date().toISOString();
  const insertResult = await pool.run(
    'INSERT INTO users (email, full_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
    [ADMIN_EMAIL.toLowerCase().trim(), ADMIN_NAME, hash, 'admin', createdAt]
  );
  await pool.run('INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, ?)', [insertResult.lastInsertRowid, 'admin']);
  console.log('Admin user created:', ADMIN_EMAIL);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
