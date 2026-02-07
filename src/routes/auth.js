const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../db/pool');
const config = require('../config');

const router = express.Router();

router.get('/login', (req, res) => {
  res.set('Allow', 'POST');
  res.status(405).json({
    error: 'Method Not Allowed',
    message: 'Use POST with JSON body: { "email", "password" }',
  });
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Bad Request', message: 'email and password are required' });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  const r = await pool.query(
    'SELECT id, email, full_name, role, password_hash FROM users WHERE email = ?',
    [normalizedEmail]
  );
  if (r.rows.length === 0) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid email or password' });
  }
  const user = r.rows[0];
  const match = await bcrypt.compare(password, user.password_hash);
  if (!match) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid email or password' });
  }
  const token = jwt.sign(
    { sub: String(user.id), email: user.email, role: user.role },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );
  if (config.nodeEnv !== 'production') {
    console.log('[LOGIN] User:', user.email);
    console.log('[LOGIN] Full JWT token (copy this):');
    console.log(token);
  }
  res.json({
    token,
    user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role },
  });
});

module.exports = router;
