// SQLite storage using Node's built-in driver. Creates tables and seed data on first start.
import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { config, projectPath, ROOT, UPLOAD_DIR } from './config.js';
import { hashPassword, isCurrentHash } from './passwords.js';

const OFFICIAL_NOTICES = 'https://khulna.polytech.gov.bd/pages/notices';
let db;

export function database() {
  if (db) return db;
  const path = projectPath(config('SQLITE_PATH', 'data/college.sqlite'));
  mkdirSync(join(path, '..'), { recursive: true });
  mkdirSync(UPLOAD_DIR, { recursive: true });
  db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, name_bn TEXT NOT NULL, code TEXT NOT NULL,
      category TEXT NOT NULL, description TEXT NOT NULL, image TEXT NOT NULL, labs TEXT NOT NULL,
      careers TEXT NOT NULL, seats INTEGER NOT NULL, position INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL, message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), status TEXT NOT NULL DEFAULT 'unread');
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, auth_version INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS request_limits (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, admin_id INTEGER, auth_version INTEGER NOT NULL DEFAULT 0, csrf TEXT NOT NULL,
      flash TEXT NOT NULL DEFAULT '', signed_in INTEGER NOT NULL DEFAULT 0, last_seen INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, category TEXT NOT NULL,
      published_on TEXT NOT NULL, link TEXT NOT NULL DEFAULT '', file TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));`);

  // Upgrade databases made by older versions without losing data.
  const columns = db.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
  if (!columns.includes('status')) db.exec("ALTER TABLE messages ADD COLUMN status TEXT NOT NULL DEFAULT 'unread'");
  db.exec(`CREATE INDEX IF NOT EXISTS messages_status_id ON messages(status, id);
    CREATE INDEX IF NOT EXISTS notices_published ON notices(published_on DESC, id DESC);`);

  db.exec('BEGIN');
  try {
    if (!db.prepare('SELECT 1 FROM departments LIMIT 1').get()) {
      const insert = db.prepare('INSERT INTO departments (id, name, name_bn, code, category, description, image, labs, careers, seats, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      for (const d of JSON.parse(readFileSync(join(ROOT, 'server/departments.json'), 'utf8'))) {
        insert.run(d.id, d.name, d.name_bn, d.code, d.category, d.description, d.image, JSON.stringify(d.labs), d.careers, d.seats, d.position);
      }
    }
    // Seed once. A meta flag stops deleted sample notices from coming back.
    db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    if (!db.prepare("SELECT 1 FROM meta WHERE key = 'notices_seeded'").get()) {
      const insert = db.prepare('INSERT INTO notices (title, category, published_on, link) VALUES (?, ?, ?, ?)');
      for (const n of JSON.parse(readFileSync(join(ROOT, 'server/notices.json'), 'utf8')).reverse()) {
        insert.run(n.title, n.category, n.published_on, OFFICIAL_NOTICES);
      }
      db.exec("INSERT INTO meta (key, value) VALUES ('notices_seeded', '1')");
    }
    const admin = db.prepare('SELECT * FROM admins ORDER BY id LIMIT 1').get();
    if (!admin || !isCurrentHash(admin.password_hash)) {
      // First start, or a database from the PHP version (bcrypt hashes): set the password from .env.
      const username = config('ADMIN_USERNAME', 'admin');
      const password = config('ADMIN_PASSWORD');
      if (password.length < 12 || password.length > 72 || password === 'replace-with-a-long-private-password' || !/^[A-Za-z0-9._-]{3,60}$/.test(username)) {
        throw new Error('Set ADMIN_USERNAME and a private ADMIN_PASSWORD of 12–72 characters in .env before first start.');
      }
      if (admin) {
        db.prepare('UPDATE admins SET username = ?, password_hash = ?, auth_version = auth_version + 1 WHERE id = ?').run(username, hashPassword(password), admin.id);
        console.log('Admin password converted for Node.js. Sign in with the password in .env.');
      } else {
        db.prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)').run(username, hashPassword(password));
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return db;
}
