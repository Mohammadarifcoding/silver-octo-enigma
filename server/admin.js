// Admin dashboard routes: sign-in, inbox, departments, notices and account.
import { randomBytes } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { currentAdmin, destroySession, rateLimited, rotateSession, saveSession, startSession, validCsrf } from './auth.js';
import { CATEGORIES, NOTICE_CATEGORIES, UPLOAD_DIR } from './config.js';
import { database } from './db.js';
import { length, readForm, redirect, send, text } from './http.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from './passwords.js';
import { today } from './notices.js';
import { dashboardPage, loginPage } from './views.js';

const PAGES = { '/admin': 'overview', '/admin/messages': 'messages', '/admin/notices': 'notices', '/admin/departments': 'departments', '/admin/account': 'account' };
const ROUTES = new Set([...Object.keys(PAGES), '/admin/', '/admin/login', '/admin/logout', '/admin/notices/delete']);
const MAX_UPLOAD = 5 * 1024 * 1024;
const FILE_TYPES = [
  { ext: 'pdf', magic: [0x25, 0x50, 0x44, 0x46] },
  { ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47] },
  { ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
];

export async function handleAdmin(req, res, url) {
  const path = url.pathname;
  if (!ROUTES.has(path)) return send(res, 404, 'Page not found.');
  const method = req.method;
  let session = startSession(req, res);
  let admin;
  ({ admin, session } = currentAdmin(req, res, session));
  const flash = session.flash;
  if (flash) { session.flash = ''; saveSession(session); }
  const ctx = { session, admin, flash, error: '', status: 200, query: url.searchParams, form: {}, res };
  const fail = (status, message) => { ctx.status = status; ctx.error = message; };
  const done = (location, message) => { session.flash = message; saveSession(session); redirect(res, location); };

  if (method === 'POST') {
    const form = await readForm(req, path === '/admin/notices' ? MAX_UPLOAD + 64 * 1024 : 32 * 1024);
    ctx.form = form;
    if (!validCsrf(session, form)) return send(res, 403, 'This form has expired. Reload the page and try again.');

    if (path === '/admin/login') {
      if (rateLimited(req, 'login', 8, 900)) {
        res.setHeader('Retry-After', '900');
        fail(429, 'Too many sign-in attempts. Please try again in 15 minutes.');
      } else {
        const password = typeof form.password === 'string' ? form.password : '';
        const candidate = database().prepare('SELECT * FROM admins WHERE username = ?').get(text(form, 'username'));
        // Always run one hash check so unknown usernames take the same time.
        const verified = password.length <= 72 && verifyPassword(password, candidate?.password_hash ?? DUMMY_HASH);
        if (candidate && verified) {
          const t = Math.floor(Date.now() / 1000);
          rotateSession(req, res, session, { admin_id: candidate.id, auth_version: candidate.auth_version, signed_in: t, last_seen: t });
          return redirect(res, '/admin');
        }
        fail(401, 'Incorrect username or password.');
      }
    } else if (!admin) return redirect(res, '/admin/login');
    else if (path === '/admin/logout') {
      destroySession(req, res, session);
      return redirect(res, '/admin/login');
    } else if (path === '/admin/messages') {
      const id = Number(text(form, 'id'));
      const status = text(form, 'status');
      if (!Number.isInteger(id) || id < 1 || !['unread', 'read', 'archived'].includes(status)) fail(422, 'Choose a valid message and status.');
      else if (!database().prepare('UPDATE messages SET status = ? WHERE id = ?').run(status, id).changes) fail(404, 'Message not found.');
      else return done(status === 'unread' ? '/admin/messages' : `/admin/messages?view=${id}`, `Marked as ${status}.`);
    } else if (path === '/admin/notices') {
      const result = await saveNotice(form);
      if (result.error) fail(result.status, result.error);
      else return done('/admin/notices', result.message);
    } else if (path === '/admin/notices/delete') {
      const notice = database().prepare('SELECT * FROM notices WHERE id = ?').get(Number(text(form, 'id')) || 0);
      if (!notice) fail(404, 'Notice not found.');
      else {
        database().prepare('DELETE FROM notices WHERE id = ?').run(notice.id);
        await removeFile(notice.file);
        return done('/admin/notices', `Deleted “${notice.title}”. It is no longer on the website.`);
      }
    } else if (path === '/admin/account') {
      if (rateLimited(req, `password-change:${admin.id}`, 8, 900)) fail(429, 'Too many attempts. Try again in 15 minutes.');
      else {
        const [current, next, confirm] = ['current_password', 'new_password', 'confirm_password'].map((k) => (typeof form[k] === 'string' ? form[k] : ''));
        if (current.length > 72 || !verifyPassword(current, admin.password_hash)) fail(422, 'Your current password is incorrect.');
        else if (next.length < 12 || next.length > 72) fail(422, 'Use a new password of 12–72 characters.');
        else if (next !== confirm) fail(422, 'The new passwords do not match.');
        else if (next === current) fail(422, 'Choose a different password.');
        else {
          database().prepare('UPDATE admins SET password_hash = ?, auth_version = auth_version + 1 WHERE id = ?').run(hashPassword(next), admin.id);
          session = rotateSession(req, res, session, { admin_id: admin.id, auth_version: admin.auth_version + 1, signed_in: session.signed_in, last_seen: session.last_seen });
          return done('/admin/account', 'Password changed. Other admin sessions have been signed out.');
        }
      }
    }
  } else if (!['GET', 'HEAD'].includes(method)) return send(res, 405, 'Method not allowed.');

  if (!admin) {
    if (path !== '/admin/login') return redirect(res, '/admin/login');
    return send(res, ctx.status, loginPage(ctx));
  }
  if (path === '/admin/notices/delete') {
    if (method !== 'POST') return redirect(res, '/admin/notices');
    ctx.form = {}; // show the list, not an edit form
    return send(res, ctx.status, dashboardPage({ ...ctx, page: 'notices', ...noticesData(ctx) }));
  }
  if (!PAGES[path]) return redirect(res, '/admin');

  const page = PAGES[path];
  const data = { overview: overviewData, messages: messagesData, notices: noticesData, departments: departmentsData, account: () => ({}) }[page](ctx);
  if (page === 'departments' && method === 'POST' && !ctx.error) return; // saved and redirected
  send(res, ctx.status, dashboardPage({ ...ctx, page, ...data }));
}

function counts() {
  return database().prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(status='unread'),0) AS unread FROM messages`).get();
}

function overviewData() {
  const db = database();
  return {
    counts: counts(),
    recent: db.prepare("SELECT * FROM messages WHERE status != 'archived' ORDER BY id DESC LIMIT 6").all(),
    notices: db.prepare('SELECT * FROM notices ORDER BY published_on DESC, id DESC LIMIT 5').all(),
    noticeCount: db.prepare('SELECT COUNT(*) AS n FROM notices WHERE published_on <= ?').get(today()).n,
    departments: db.prepare('SELECT seats FROM departments').all(),
  };
}

function messagesData(ctx) {
  const db = database();
  const q = (ctx.query.get('q') || '').trim().slice(0, 200);
  let filter = ctx.query.get('status') || '';
  if (!['unread', 'read', 'archived'].includes(filter)) filter = '';
  const where = []; const params = [];
  if (filter) { where.push('status = ?'); params.push(filter); }
  if (q) { where.push('(name LIKE ? OR email LIKE ? OR topic LIKE ? OR message LIKE ?)'); params.push(...Array(4).fill(`%${q}%`)); }
  const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const messageCount = db.prepare(`SELECT COUNT(*) AS n FROM messages${clause}`).get(...params).n;
  const totalPages = Math.max(1, Math.ceil(messageCount / 20));
  const number = Math.min(totalPages, Math.max(1, parseInt(ctx.query.get('page'), 10) || 1));
  const messages = db.prepare(`SELECT * FROM messages${clause} ORDER BY id DESC LIMIT 20 OFFSET ?`).all(...params, (number - 1) * 20);
  const viewId = Number(ctx.query.get('view'));
  let selected = messages[0] ?? null;
  if (ctx.query.has('view')) {
    selected = Number.isInteger(viewId) && viewId > 0 ? db.prepare('SELECT * FROM messages WHERE id = ?').get(viewId) ?? null : null;
    if (!selected) { ctx.status = 404; ctx.error = 'Message not found.'; }
    // Opening an unread enquiry marks it as read, like an email inbox.
    else if (selected.status === 'unread') {
      db.prepare("UPDATE messages SET status = 'read' WHERE id = ?").run(selected.id);
      selected.status = 'read';
      const listed = messages.find((m) => m.id === selected.id);
      if (listed) listed.status = 'read';
    }
  }
  return { counts: counts(), q, filter, messageCount, totalPages, number, messages, selected };
}

function noticesData(ctx) {
  const db = database();
  const notices = db.prepare('SELECT * FROM notices ORDER BY published_on DESC, id DESC').all();
  let editing = null;
  const editId = ctx.form.id ?? ctx.query.get('edit');
  if (editId) {
    editing = notices.find((n) => String(n.id) === String(editId)) ?? null;
    if (!editing && !ctx.error) { ctx.status = 404; ctx.error = 'Notice not found.'; }
  }
  // After a failed save, show what the admin typed rather than the stored values.
  if (ctx.error && ctx.form.title !== undefined) {
    editing = { ...(editing || {}), id: editing?.id, title: text(ctx.form, 'title'), category: text(ctx.form, 'category'), published_on: text(ctx.form, 'published_on'), link: text(ctx.form, 'link') };
  }
  return { counts: counts(), notices, editing, creating: ctx.query.has('new') || (ctx.error && !editing?.id && ctx.form.title !== undefined) };
}

async function saveNotice(form) {
  const db = database();
  const id = text(form, 'id');
  const existing = id ? db.prepare('SELECT * FROM notices WHERE id = ?').get(Number(id) || 0) : null;
  if (id && !existing) return { status: 404, error: 'Notice not found.' };
  const title = text(form, 'title');
  const category = text(form, 'category');
  const publishedOn = text(form, 'published_on');
  const link = text(form, 'link');
  const file = form.file instanceof File && form.file.size > 0 ? form.file : null;
  if (length(title) < 3 || length(title) > 300) return { status: 422, error: 'Write a notice title of 3–300 characters.' };
  if (!NOTICE_CATEGORIES[category]) return { status: 422, error: 'Choose a category.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(publishedOn) || Number.isNaN(Date.parse(publishedOn)) || new Date(publishedOn).toISOString().slice(0, 10) !== publishedOn) {
    return { status: 422, error: 'Choose a valid publish date.' };
  }
  if (link && (link.length > 500 || !/^https?:\/\/[^\s]+$/i.test(link))) return { status: 422, error: 'The link must start with http:// or https://.' };

  let stored = existing?.file ?? '';
  let storedName = existing?.file_name ?? '';
  if (file) {
    if (file.size > MAX_UPLOAD) return { status: 413, error: 'The file is larger than 5 MB.' };
    const bytes = Buffer.from(await file.arrayBuffer());
    const type = FILE_TYPES.find((t) => t.magic.every((b, i) => bytes[i] === b));
    if (!type) return { status: 422, error: 'Attach a PDF, PNG or JPG file.' };
    const name = `${randomBytes(16).toString('hex')}.${type.ext}`;
    await writeFile(join(UPLOAD_DIR, name), bytes);
    await removeFile(stored);
    stored = name;
    storedName = file.name.replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 120) || `notice.${type.ext}`;
  } else if (form.remove_file === 'on' && stored) {
    await removeFile(stored);
    stored = ''; storedName = '';
  }

  if (existing) {
    db.prepare('UPDATE notices SET title = ?, category = ?, published_on = ?, link = ?, file = ?, file_name = ? WHERE id = ?')
      .run(title, category, publishedOn, link, stored, storedName, existing.id);
    return { message: 'Notice updated. The website shows the change now.' };
  }
  db.prepare('INSERT INTO notices (title, category, published_on, link, file, file_name) VALUES (?, ?, ?, ?, ?, ?)')
    .run(title, category, publishedOn, link, stored, storedName);
  return { message: 'Notice published.' };
}

async function removeFile(name) {
  if (name && /^[a-f0-9]{32}\.(pdf|png|jpg)$/.test(name)) await unlink(join(UPLOAD_DIR, name)).catch(() => {});
}

function departmentsData(ctx) {
  const db = database();
  const departments = db.prepare('SELECT * FROM departments ORDER BY position').all();
  const editId = ctx.form.id !== undefined ? text(ctx.form, 'id') : ctx.query.get('edit') || '';
  let editing = departments.find((d) => d.id === editId) ?? null;
  const posted = ctx.form.csrf !== undefined;
  if (posted && editId === '') { ctx.status = 422; ctx.error = 'Choose a department to update.'; }
  if (editId && !editing) { ctx.status = 404; ctx.error = 'Department not found.'; }
  if (posted && editing) {
    editing = { ...editing };
    for (const key of ['name', 'name_bn', 'code', 'category', 'description', 'careers']) editing[key] = text(ctx.form, key);
    const labsInput = text(ctx.form, 'labs');
    const labs = labsInput.split('\n').map((s) => s.trim()).filter(Boolean);
    editing.labs = JSON.stringify(labs);
    editing.seats = text(ctx.form, 'seats');
    const seats = /^\d+$/.test(editing.seats) ? Number(editing.seats) : NaN;
    if (length(editing.name) < 3 || length(editing.name) > 150 || length(editing.name_bn) > 150
      || !/^[A-Za-z0-9-]{2,12}$/.test(editing.code) || !CATEGORIES[editing.category]
      || length(editing.description) < 20 || length(editing.description) > 2000
      || length(editing.careers) > 500 || labs.length > 12 || labsInput.length > 1500
      || !(seats >= 0 && seats <= 10000 && seats % 2 === 0)) {
      ctx.status = 422; ctx.error = 'Check the department fields. Use a description of 20–2,000 characters and an even number of seats from 0 to 10,000.';
    } else if (db.prepare('SELECT 1 FROM departments WHERE code = ? COLLATE NOCASE AND id != ?').get(editing.code, editing.id)) {
      ctx.status = 422; ctx.error = 'Another department already uses this code.';
    } else {
      db.prepare('UPDATE departments SET name=?, name_bn=?, code=?, category=?, description=?, labs=?, careers=?, seats=? WHERE id=?')
        .run(editing.name, editing.name_bn, editing.code, editing.category, editing.description, editing.labs, editing.careers, seats, editing.id);
      ctx.session.flash = 'Department saved. The website shows the change now.';
      saveSession(ctx.session);
      redirect(ctx.res, '/admin/departments');
    }
  }
  return { counts: counts(), departments, editing };
}
