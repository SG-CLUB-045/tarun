const TTL_MS = (parseInt(process.env.PROFILE_CACHE_TTL_SECONDS, 10) || 300) * 1000;
const store = new Map();

function get(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

function set(key, value) {
  store.set(key, { value, expiresAt: Date.now() + TTL_MS });
}

function del(key) {
  store.delete(key);
}

function invalidateUser(targetUserId) {
  const prefix = `profile:${targetUserId}:`;
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

function cacheKey(targetUserId, requesterRole) {
  return `profile:${targetUserId}:${requesterRole}`;
}

module.exports = { get, set, del, invalidateUser, cacheKey };
