const express = require('express');
const { pool } = require('../db/pool');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.post('/:classId/teachers', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden', message: 'Only admin can assign teachers to classes' });
  }
  const classId = parseInt(req.params.classId, 10);
  const teacherId = req.body?.teacherId != null ? parseInt(req.body.teacherId, 10) : NaN;
  if (!Number.isInteger(classId) || classId < 1 || !Number.isInteger(teacherId) || teacherId < 1) {
    return res.status(400).json({ error: 'Bad Request', message: 'classId and teacherId must be positive integers' });
  }
  try {
    await pool.run('INSERT INTO teacher_classes (teacher_id, class_id) VALUES (?, ?)', [teacherId, classId]);
    return res.status(201).json({ message: 'Teacher assigned to class', teacherId, classId });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT') {
      if (err.message.includes('UNIQUE')) {
        return res.status(409).json({ error: 'Conflict', message: 'Teacher already assigned to this class' });
      }
      return res.status(400).json({ error: 'Bad Request', message: 'Invalid teacherId or classId' });
    }
    throw err;
  }
});

module.exports = router;
