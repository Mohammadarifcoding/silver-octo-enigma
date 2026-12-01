// Admin sessions stored in SQLite, CSRF tokens and request rate limits.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { database } from './db.js';
import { cookies } from './http.js';

export const COOKIE = 'kpi_admin';
export const IDLE_LIMIT = 30 * 60;      // seconds of inactivity before sign-out
export const SESSION_LIMIT = 8 * 3600;  // longest session, in seconds
const now = () => Math.floor(Date.now() / 1000);
const token = () => randomBytes(32).toString('hex');
const digest = (value) => createHash('sha256').update(value).digest('hex');

function setCookie(req, res, value, maxAge) {
  const secure = config('COOKIE_SECURE') === 'true' || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/admin; HttpOnly; SameSite=Strict${secure}${maxAge === undefined ? '' : `; Max-Age=${maxAge}`}`);
}

function create(req, res, fields = {}) {
  const id = token();
  const session = { admin_id: null, auth_version: 0, csrf: token(), flash: '', signed_in: 0, last_seen: now(), ...fields };
  database().prepare('INSERT INTO sessions (id, admin_id, auth_version, csrf, flash, signed_in, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(digest(id), session.admin_id, session.auth_version, session.csrf, session.flash, session.signed_in, session.last_seen);
  setCookie(req, res, id);
  return { ...session, key: digest(id) };
}

/** Loads the visitor's session, or starts a new one. Unknown cookie values are never reused. */
export function startSession(req, res) {
  const db = database();
  db.prepare('DELETE FROM sessions WHERE last_seen < ?').run(now() - SESSION_LIMIT);
  const id = cookies(req)[COOKIE];
  const row = id && /^[a-f0-9]{64}$/.test(id) ? db.prepare('SELECT * FROM sessions WHERE id = ?').get(digest(id)) : null;
  if (!row) return create(req, res);
  return { ...row, key: row.id };
}

/** Starts a fresh session ID (after sign-in, sign-out or password change) and drops the old one. */
export function rotateSession(req, res, session, fields) {
  database().prepare('DELETE FROM sessions WHERE id = ?').run(session.key);
  return create(req, res, fields);
}

export function saveSession(session) {
  database().prepare('UPDATE sessions SET admin_id = ?, auth_version = ?, csrf = ?, flash = ?, signed_in = ?, last_seen = ? WHERE id = ?')
    .run(session.admin_id, session.auth_version, session.csrf, session.flash, session.signed_in, session.last_seen, session.key);
}

export function destroySession(req, res, session) {
  database().prepare('DELETE FROM sessions WHERE id = ?').run(session.key);
  setCookie(req, res, '', 0);
}

/** Returns the signed-in admin, or null. Expired sessions are reset with a message. */
export function currentAdmin(req, res, session) {
  if (!session.admin_id) return { admin: null, session };
  const admin = database().prepare('SELECT * FROM admins WHERE id = ?').get(session.admin_id);
  const t = now();
  if (!admin || admin.auth_version !== session.auth_version || t - session.last_seen > IDLE_LIMIT || t - session.signed_in > SESSION_LIMIT) {
    return { admin: null, session: rotateSession(req, res, session, { flash: 'Your session ended. Please sign in again.' }) };
  }
  session.last_seen = t;
  saveSession(session);
  return { admin, session };
}

export function validCsrf(session, data) {
  const sent = typeof data?.csrf === 'string' ? data.csrf : '';
  return sent.length === session.csrf.length && timingSafeEqual(Buffer.from(sent), Buffer.from(session.csrf));
}

/** Counts hits per action and client address. Returns true once the limit is passed. */
export function rateLimited(req, action, max, seconds) {
  const db = database();
  const t = now();
  db.prepare('DELETE FROM request_limits WHERE expires < ?').run(t);
  const row = db.prepare(`INSERT INTO request_limits (bucket, hits, expires) VALUES (?, 1, ?)
    ON CONFLICT(bucket) DO UPDATE SET hits = hits + 1 RETURNING hits`).get(digest(`${action}:${req.socket.remoteAddress}`), t + seconds);
  return row.hits > max;
}
