const express = require('express');
const config = require('./config');
const usersRouter = require('./routes/users');
const authRouter = require('./routes/auth');
const classesRouter = require('./routes/classes');

const app = express();
app.use(express.json());

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    console.info(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - start}ms`);
  });
  next();
});

app.use('/api/v1/users', usersRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/classes', classesRouter);

app.get('/', (req, res) => {
  res.json({
    name: 'Edudibon User Management API',
    version: 'v1',
    endpoints: [
      { method: 'POST', path: '/api/v1/auth/login', description: 'Login. Body: { "email", "password" }' },
      { method: 'POST', path: '/api/v1/users/register', description: 'Register. Bearer <JWT>. Body: { "email", "fullName", "password", "role", "classId"?(student) }' },
      { method: 'GET', path: '/api/v1/users/:userId', description: 'Get profile. Bearer <JWT>. Role-aware, cached.' },
      { method: 'PUT', path: '/api/v1/users/:userId', description: 'Update profile. Bearer <JWT>. Field-level RBAC.' },
      { method: 'PUT', path: '/api/v1/users/:userId/roles', description: 'Assign roles. Admin only. Body: { "roles": [] }' },
      { method: 'POST', path: '/api/v1/classes/:classId/teachers', description: 'Admin: assign teacher. Body: { "teacherId" }' },
    ],
    health: '/health',
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Not Found', message: `${req.method} ${req.path} not found` });
});

app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal Server Error',
    message: config.nodeEnv === 'production' ? 'An error occurred' : err.message,
  });
});

const server = app.listen(config.port, () => {
  console.info(`Edudibon User Management listening on port ${config.port}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is in use. Set PORT in .env or stop the other process.`);
    process.exit(1);
  }
  throw err;
});
