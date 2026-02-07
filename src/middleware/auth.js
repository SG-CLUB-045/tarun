const jwt = require('jsonwebtoken');
const config = require('../config');

const VALID_ROLES = ['admin', 'teacher', 'student', 'parent'];

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Missing or invalid Authorization header' });
  }
  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, config.jwt.secret);
    if (!decoded.sub || !decoded.role || !VALID_ROLES.includes(decoded.role)) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Invalid token claims' });
    }
    req.user = { id: Number(decoded.sub), email: decoded.email, role: decoded.role };
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid or expired token' });
  }
}

module.exports = { requireAuth, VALID_ROLES };
