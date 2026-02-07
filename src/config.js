require('dotenv').config();
const path = require('path');

const dbPathRaw = process.env.DATABASE_PATH || 'data/edudibon.sqlite';
const dbPath = path.isAbsolute(dbPathRaw) ? dbPathRaw : path.join(process.cwd(), dbPathRaw);

module.exports = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  jwt: {
    secret: process.env.JWT_SECRET || 'change-me-in-production-use-long-secret',
    expiresIn: process.env.JWT_EXPIRY || '1h',
  },
  db: { path: dbPath },
};
