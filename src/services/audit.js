const { pool } = require('../db/pool');

const EVENT_USER_REGISTER = 'USER_REGISTER';
const EVENT_USER_PROFILE_UPDATE = 'USER_PROFILE_UPDATE';
const EVENT_USER_ROLE_UPDATE = 'USER_ROLE_UPDATE';

async function logAudit(event, actorId, targetId, metadata = null) {
  try {
    await pool.run(
      `INSERT INTO audit_log (event, actor_id, target_id, metadata) VALUES (?, ?, ?, ?)`,
      [event, actorId ?? null, targetId ?? null, metadata ? JSON.stringify(metadata) : null]
    );
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
}

module.exports = { logAudit, EVENT_USER_REGISTER, EVENT_USER_PROFILE_UPDATE, EVENT_USER_ROLE_UPDATE };
