const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { pool } = require('../db/pool');
const { requireAuth, VALID_ROLES } = require('../middleware/auth');
const { validateRegisterBody } = require('../middleware/validateRegister');
const { logAudit, EVENT_USER_REGISTER, EVENT_USER_PROFILE_UPDATE, EVENT_USER_ROLE_UPDATE } = require('../services/audit');
const cache = require('../services/cache');

const router = express.Router();

function canCreateRole(callerRole, requestedRole) {
  if (requestedRole === 'admin') return false;
  if (callerRole === 'admin') return ['teacher', 'parent', 'student'].includes(requestedRole);
  if (callerRole === 'teacher' && requestedRole === 'student') return true;
  return false;
}

async function getTeacherClassIds(teacherId) {
  const r = await pool.query('SELECT class_id FROM teacher_classes WHERE teacher_id = ?', [teacherId]);
  return r.rows.map((row) => row.class_id);
}

async function getParentStudentIds(parentId) {
  const r = await pool.query('SELECT student_id FROM parent_students WHERE parent_id = ?', [parentId]);
  return r.rows.map((row) => row.student_id);
}

function logProfileAccess(requesterId, targetUserId, allowed) {
  const entry = JSON.stringify({ event: 'PROFILE_ACCESS', requesterId, targetUserId, allowed, at: new Date().toISOString() });
  console.log(entry);
  if (!allowed) console.warn(entry);
}

function buildProfile(target, requesterRole) {
  const base = { id: target.id, fullName: target.full_name, role: target.role };
  if (requesterRole === 'admin') {
    return {
      ...base,
      email: target.email,
      phone: target.phone ?? undefined,
      department: target.department ?? undefined,
      classId: target.class_id ?? undefined,
      gpa: target.gpa ?? undefined,
      enrollmentYear: target.enrollment_year ?? undefined,
      homeAddress: target.home_address ?? undefined,
      createdAt: target.created_at,
      updatedAt: target.updated_at ?? undefined,
    };
  }
  if (requesterRole === 'teacher' && target.role === 'student') {
    return { ...base, classId: target.class_id, gpa: target.gpa ?? undefined, enrollmentYear: target.enrollment_year ?? undefined };
  }
  if (requesterRole === 'student' || requesterRole === 'parent') {
    const self = {
      ...base,
      email: target.email,
      classId: target.class_id ?? undefined,
      gpa: target.gpa ?? undefined,
      enrollmentYear: target.enrollment_year ?? undefined,
      homeAddress: target.home_address ?? undefined,
      createdAt: target.created_at,
      updatedAt: target.updated_at ?? undefined,
    };
    if (requesterRole === 'parent') self.phone = target.phone ?? undefined;
    return self;
  }
  return base;
}

function buildProfileParentViewingChild(target) {
  return {
    id: target.id,
    fullName: target.full_name,
    role: target.role,
    classId: target.class_id,
    gpa: target.gpa ?? undefined,
    enrollmentYear: target.enrollment_year ?? undefined,
  };
}

async function canViewProfile(requesterId, requesterRole, targetUserId, target) {
  if (requesterRole === 'admin') return true;
  if (requesterId === targetUserId) return true;
  if (requesterRole === 'teacher') {
    if (target.role !== 'student') return false;
    const classIds = await getTeacherClassIds(requesterId);
    return target.class_id != null && classIds.includes(target.class_id);
  }
  if (requesterRole === 'student') return false;
  if (requesterRole === 'parent') {
    const childIds = await getParentStudentIds(requesterId);
    return childIds.includes(targetUserId);
  }
  return false;
}

const PHONE_REGEX = /^[+]?[\d\s\-()]{10,20}$/;
const UPDATABLE_BY_STUDENT = ['phone', 'address'];
const UPDATABLE_BY_PARENT = ['phone', 'address'];
const UPDATABLE_BY_TEACHER_SELF = ['phone', 'address', 'fullName'];
const UPDATABLE_BY_TEACHER_STUDENT = ['phone', 'address'];
const UPDATABLE_BY_ADMIN = ['fullName', 'phone', 'address', 'department', 'role'];

router.get('/register', (req, res) => {
  res.set('Allow', 'POST');
  res.status(405).json({ error: 'Method Not Allowed', message: 'Use POST with Authorization: Bearer <token>' });
});

router.get('/:userId', requireAuth, async (req, res) => {
  const requester = req.user;
  const targetUserId = parseInt(req.params.userId, 10);
  if (!Number.isInteger(targetUserId) || targetUserId < 1) {
    return res.status(400).json({ error: 'Bad Request', message: 'Invalid userId' });
  }
  const targetResult = await pool.query(
    `SELECT id, email, full_name, role, class_id, created_at, updated_at, phone, department, gpa, enrollment_year, home_address FROM users WHERE id = ?`,
    [targetUserId]
  );
  if (targetResult.rows.length === 0) {
    return res.status(404).json({ error: 'Not Found', message: 'User not found' });
  }
  const target = targetResult.rows[0];
  const allowed = await canViewProfile(requester.id, requester.role, targetUserId, target);
  if (!allowed) {
    logProfileAccess(requester.id, targetUserId, false);
    return res.status(403).json({ error: 'Forbidden', message: 'You are not allowed to view this profile' });
  }
  const key = cache.cacheKey(targetUserId, requester.role);
  let profile = cache.get(key);
  if (profile) {
    logProfileAccess(requester.id, targetUserId, true);
    return res.status(200).json(profile);
  }
  profile = requester.role === 'parent' && requester.id !== targetUserId
    ? buildProfileParentViewingChild(target)
    : buildProfile(target, requester.role);
  cache.set(key, profile);
  logProfileAccess(requester.id, targetUserId, true);
  return res.status(200).json(profile);
});

router.post('/register', requireAuth, async (req, res) => {
  const caller = req.user;
  const validation = validateRegisterBody(req.body);
  if (!validation.valid) {
    return res.status(400).json({ error: 'Bad Request', message: 'Validation failed', details: validation.errors });
  }
  const { email, fullName, password, role, classId } = validation.normalized;
  if (!canCreateRole(caller.role, role)) {
    return res.status(403).json({ error: 'Forbidden', message: `Your role (${caller.role}) is not allowed to create role ${role}` });
  }
  if (caller.role === 'teacher' && role === 'student') {
    const teacherClassIds = await getTeacherClassIds(caller.id);
    if (!teacherClassIds.includes(classId)) {
      return res.status(403).json({ error: 'Forbidden', message: 'You can only register students for a class you teach' });
    }
  }
  const existing = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  if (existing.rows.length > 0) {
    return res.status(409).json({ error: 'Conflict', message: 'A user with this email already exists' });
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const createdAt = new Date().toISOString();
  let newUser;
  try {
    const insertResult = await pool.run(
      `INSERT INTO users (email, full_name, password_hash, role, class_id, created_by_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [email, fullName, passwordHash, role, role === 'student' ? classId : null, caller.id, createdAt]
    );
    const id = insertResult.lastInsertRowid;
    await pool.run('INSERT INTO user_roles (user_id, role) VALUES (?, ?)', [id, role]);
    const r = await pool.query('SELECT id, email, full_name, role, class_id, created_at FROM users WHERE id = ?', [id]);
    newUser = r.rows[0];
    if (!newUser) throw new Error('User not found after insert');
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT' && err.message.includes('FOREIGN KEY')) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invalid classId' });
    }
    console.error('User creation failed:', err.message);
    return res.status(500).json({ error: 'Internal Server Error', message: 'User registration failed', ...(config.nodeEnv !== 'production' && { detail: err.message }) });
  }
  const token = jwt.sign(
    { sub: String(newUser.id), email: newUser.email, role: newUser.role },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );
  await logAudit(EVENT_USER_REGISTER, caller.id, newUser.id, { newUserEmail: newUser.email, newUserRole: newUser.role });
  console.info(JSON.stringify({ event: 'USER_REGISTER', creatorId: caller.id, newUserId: newUser.id, role: newUser.role, at: new Date().toISOString() }));
  return res.status(201).json({
    id: newUser.id,
    email: newUser.email,
    fullName: newUser.full_name,
    role: newUser.role,
    createdAt: newUser.created_at,
    token,
  });
});

router.put('/:userId', requireAuth, async (req, res) => {
  const caller = req.user;
  const targetUserId = parseInt(req.params.userId, 10);
  if (!Number.isInteger(targetUserId) || targetUserId < 1) {
    return res.status(400).json({ error: 'Bad Request', message: 'Invalid userId' });
  }
  const targetResult = await pool.query(
    'SELECT id, full_name, role, class_id, phone, department, home_address, gpa FROM users WHERE id = ?',
    [targetUserId]
  );
  if (targetResult.rows.length === 0) {
    return res.status(404).json({ error: 'Not Found', message: 'User not found' });
  }
  const target = targetResult.rows[0];
  const body = req.body || {};
  const updates = {};
  const changes = {};
  if (body.fullName !== undefined) {
    if (typeof body.fullName !== 'string' || body.fullName.trim() === '') {
      return res.status(400).json({ error: 'Bad Request', message: 'fullName must be non-empty string' });
    }
    updates.fullName = body.fullName.trim();
  }
  if (body.phone !== undefined) {
    if (typeof body.phone !== 'string' || !PHONE_REGEX.test(body.phone.trim())) {
      return res.status(400).json({ error: 'Bad Request', message: 'phone format invalid' });
    }
    updates.phone = body.phone.trim();
  }
  if (body.address !== undefined) {
    updates.home_address = typeof body.address === 'string' ? body.address.trim() : null;
  }
  if (body.department !== undefined) {
    updates.department = typeof body.department === 'string' ? body.department.trim() : null;
  }
  if (body.role !== undefined) {
    if (!VALID_ROLES.includes(String(body.role).toLowerCase())) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invalid role' });
    }
    updates.role = String(body.role).toLowerCase();
  }
  let allowedFields;
  if (caller.role === 'admin') allowedFields = UPDATABLE_BY_ADMIN;
  else if (caller.id === targetUserId) {
    allowedFields = caller.role === 'student' ? UPDATABLE_BY_STUDENT : UPDATABLE_BY_TEACHER_SELF;
  } else if (caller.role === 'parent') {
    const childIds = await getParentStudentIds(caller.id);
    allowedFields = childIds.includes(targetUserId) ? UPDATABLE_BY_PARENT : [];
  } else if (caller.role === 'teacher') {
    const classIds = await getTeacherClassIds(caller.id);
    allowedFields = target.role === 'student' && target.class_id != null && classIds.includes(target.class_id) ? UPDATABLE_BY_TEACHER_STUDENT : [];
  } else allowedFields = [];
  if (updates.role !== undefined && caller.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden', message: 'Only admin can change role' });
  }
  if (updates.department !== undefined && !allowedFields.includes('department')) {
    return res.status(403).json({ error: 'Forbidden', message: 'Cannot update department' });
  }
  if (updates.fullName !== undefined && !allowedFields.includes('fullName')) {
    return res.status(403).json({ error: 'Forbidden', message: 'Cannot update fullName' });
  }
  if (updates.phone !== undefined && !allowedFields.includes('phone')) {
    return res.status(403).json({ error: 'Forbidden', message: 'Cannot update phone' });
  }
  if (updates.home_address !== undefined && !allowedFields.includes('address')) {
    return res.status(403).json({ error: 'Forbidden', message: 'Cannot update address' });
  }
  if (Object.keys(updates).length === 0) {
    const r = await pool.query('SELECT id, full_name, role, phone, home_address, updated_at FROM users WHERE id = ?', [targetUserId]);
    const u = r.rows[0];
    return res.status(200).json({
      id: u.id,
      fullName: u.full_name,
      role: u.role,
      phone: u.phone ?? undefined,
      address: u.home_address ?? undefined,
      updatedAt: u.updated_at ?? undefined,
    });
  }
  const setClauses = [];
  const values = [];
  if (updates.fullName !== undefined) { setClauses.push('full_name = ?'); values.push(updates.fullName); changes.fullName = { old: target.full_name, new: updates.fullName }; }
  if (updates.phone !== undefined) { setClauses.push('phone = ?'); values.push(updates.phone); changes.phone = { old: target.phone ?? null, new: updates.phone }; }
  if (updates.home_address !== undefined) { setClauses.push('home_address = ?'); values.push(updates.home_address); changes.address = { old: target.home_address ?? null, new: updates.home_address }; }
  if (updates.department !== undefined) { setClauses.push('department = ?'); values.push(updates.department); changes.department = { old: target.department ?? null, new: updates.department }; }
  if (updates.role !== undefined) { setClauses.push('role = ?'); values.push(updates.role); changes.role = { old: target.role, new: updates.role }; }
  const updatedAt = new Date().toISOString();
  setClauses.push('updated_at = ?');
  values.push(updatedAt);
  values.push(targetUserId);
  await pool.run(`UPDATE users SET ${setClauses.join(', ')} WHERE id = ?`, values);
  await logAudit(EVENT_USER_PROFILE_UPDATE, caller.id, targetUserId, {
    event: 'USER_PROFILE_UPDATE',
    timestamp: updatedAt,
    userId: targetUserId,
    updatedBy: caller.id,
    changes,
  });
  cache.invalidateUser(targetUserId);
  const out = await pool.query('SELECT id, full_name, role, phone, home_address, updated_at FROM users WHERE id = ?', [targetUserId]);
  const u = out.rows[0];
  return res.status(200).json({
    id: u.id,
    fullName: u.full_name,
    role: u.role,
    phone: u.phone ?? undefined,
    address: u.home_address ?? undefined,
    updatedAt: u.updated_at ?? undefined,
  });
});

router.put('/:userId/roles', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden', message: 'Only admin can assign roles' });
  }
  const targetUserId = parseInt(req.params.userId, 10);
  if (!Number.isInteger(targetUserId) || targetUserId < 1) {
    return res.status(400).json({ error: 'Bad Request', message: 'Invalid userId' });
  }
  const roles = req.body?.roles;
  if (!Array.isArray(roles) || roles.length === 0) {
    return res.status(400).json({ error: 'Bad Request', message: 'roles must be a non-empty array' });
  }
  const normalizedRoles = roles.map(r => String(r).trim().toLowerCase()).filter(Boolean);
  if (normalizedRoles.length === 0) {
    return res.status(400).json({ error: 'Bad Request', message: 'No valid roles' });
  }
  const invalid = normalizedRoles.filter(r => !VALID_ROLES.includes(r));
  if (invalid.length > 0) {
    return res.status(400).json({ error: 'Bad Request', message: 'Invalid roles: ' + invalid.join(', ') });
  }
  const targetResult = await pool.query('SELECT id, full_name FROM users WHERE id = ?', [targetUserId]);
  if (targetResult.rows.length === 0) {
    return res.status(404).json({ error: 'Not Found', message: 'User not found' });
  }
  const adminCount = await pool.query('SELECT COUNT(*) as c FROM user_roles WHERE role = ?', ['admin']);
  const isLastAdmin = (Number(adminCount.rows[0]?.c) || 0) <= 1;
  const targetRoles = await pool.query('SELECT role FROM user_roles WHERE user_id = ?', [targetUserId]);
  const targetIsAdmin = targetRoles.rows.some(r => r.role === 'admin');
  if (targetUserId === req.user.id && targetIsAdmin && !normalizedRoles.includes('admin')) {
    if (isLastAdmin) {
      return res.status(403).json({ error: 'Forbidden', message: 'Cannot remove your own admin role when you are the last admin' });
    }
  }
  const oldRoles = targetRoles.rows.map(r => r.role);
  await pool.run('DELETE FROM user_roles WHERE user_id = ?', [targetUserId]);
  for (const role of normalizedRoles) {
    await pool.run('INSERT INTO user_roles (user_id, role) VALUES (?, ?)', [targetUserId, role]);
  }
  const primaryRole = normalizedRoles[0];
  await pool.run('UPDATE users SET role = ?, updated_at = ? WHERE id = ?', [primaryRole, new Date().toISOString(), targetUserId]);
  await logAudit(EVENT_USER_ROLE_UPDATE, req.user.id, targetUserId, {
    event: 'USER_ROLE_UPDATE',
    timestamp: new Date().toISOString(),
    userId: targetUserId,
    updatedBy: req.user.id,
    oldRoles,
    newRoles: normalizedRoles,
  });
  cache.invalidateUser(targetUserId);
  return res.status(200).json({
    id: targetUserId,
    fullName: targetResult.rows[0].full_name,
    roles: normalizedRoles,
    updatedAt: new Date().toISOString(),
  });
});

module.exports = router;
