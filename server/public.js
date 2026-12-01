// Public website: fills the HTML pages with departments and notices from SQLite, and saves contact messages.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { rateLimited } from './auth.js';
import { ROOT, TOPICS } from './config.js';
import { database } from './db.js';
import { HttpError, html, length, readBody, sendJson, text } from './http.js';
import { categoryLabel, isNew, noticeDate, noticeHref, publishedNotices } from './notices.js';

export const PAGES = ['index.html', 'about.html', 'admission.html', 'notices.html', 'contact.html', 'departments.html'];
// A version tag on the CSS and JS links, so browsers fetch the new file after a change.
const versioned = (file) => `${file}?v=${Math.floor(statSync(join(ROOT, file)).mtimeMs).toString(36)}`;
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function departmentCard(d) {
  return html`<article class="dept-card" id="${d.id}" data-group="${d.category}">
        <div class="img"><img src="/${d.image}" alt="${d.name}" loading="lazy"><span class="code">${d.code}</span></div>
        <div class="body"><h3>${d.name}</h3><p class="bn">${d.name_bn}</p><p>${d.description}</p>
        <ul class="labs">${JSON.parse(d.labs).map((lab) => html`<li>${lab}</li>`)}</ul><p><strong>Careers:</strong> ${d.careers}</p>
        <div class="foot"><b>${d.seats}</b> seats a year</div></div></article>`;
}

const tagClass = (category) => (['admission', 'exam'].includes(category) ? `tag ${category}` : 'tag');
const linkAttrs = (n) => (n.file || n.link ? html` target="_blank" rel="noopener"` : '');

function noticeRows(notices) {
  return notices.map((n) => {
    const href = noticeHref(n);
    return html`<tr data-cat="${n.category}"><td class="bn">${n.title}${isNew(n) ? html` <span class="tag new">New</span>` : ''}</td><td><span class="${tagClass(n.category)}">${categoryLabel(n.category)}</span></td><td>${noticeDate(n.published_on).full}</td><td>${href ? html`<a class="link-arrow" href="${href}"${linkAttrs(n)}>View</a>` : '—'}</td></tr>`;
  }).join('\n            ');
}

function noticeList(notices) {
  return notices.map((n) => {
    const date = noticeDate(n.published_on);
    return html`<li data-cat="${n.category}">
            <a class="notice" href="${noticeHref(n) || 'notices.html'}"${linkAttrs(n)}>
              <span class="date-chip"><b>${date.day}</b><span>${date.month}</span></span>
              <span><h4>${n.title}</h4><span class="meta">${isNew(n) ? html`<span class="tag new">New</span>` : ''}<span class="${tagClass(n.category)}">${categoryLabel(n.category)}</span></span></span>
            </a>
          </li>`;
  }).join('\n          ');
}

function noticeTicker(notices) {
  const item = (n, hidden) => {
    const date = noticeDate(n.published_on);
    return html`<a href="${noticeHref(n) || 'notices.html'}"${linkAttrs(n)}${hidden ? html` aria-hidden="true" tabindex="-1"` : ''}><time>${date.day} ${date.month}</time>${n.title}</a>`;
  };
  // The list is repeated once so the scrolling ticker loops without a gap.
  return [...notices.map((n) => item(n, false)), ...notices.map((n) => item(n, true))].join('\n          ');
}

export function renderPage(file) {
  let page = readFileSync(join(ROOT, file), 'utf8');
  const departments = database().prepare('SELECT * FROM departments ORDER BY position').all();
  let total = 0;
  for (const d of departments) {
    total += d.seats;
    if (file === 'index.html') {
      const row = new RegExp(`<a class="tech-row[^"]*" href="departments.html#${escapeRegExp(d.id)}"[^>]*>[\\s\\S]*?</a>`);
      page = page.replace(row, (match) => match
        .replace(/<h3>[\s\S]*?<\/h3>/, () => html`<h3>${d.name}<small>${d.name_bn}</small></h3>`.value)
        .replace(/<b>\d+<\/b>/, () => html`<b>${d.seats}</b>`.value));
    }
  }
  const links = departments.map((d) => html`<a href="departments.html#${d.id}">${d.name} <span>${d.code}</span></a>`).join('');
  page = page.replace(/<div class="dropdown">[\s\S]*?<\/div>/, () => `<div class="dropdown">${links}</div>`);

  const fill = {
    '{{DEPARTMENT_CARDS}}': () => departments.map(departmentCard).join(''),
    '{{DEPARTMENT_ROWS}}': () => departments.map((d) => html`<tr><td>${d.name}</td><td>${d.code}</td><td class="num">${d.seats / 2}</td><td class="num">${d.seats / 2}</td><td class="num">${d.seats}</td></tr>`).join(''),
    '{{DEPARTMENT_TOTAL}}': () => `<tr><td>Total</td><td></td><td class="num">${total / 2}</td><td class="num">${total / 2}</td><td class="num">${total.toLocaleString('en-US')}</td></tr>`,
    '{{NOTICE_ROWS}}': () => noticeRows(publishedNotices()),
    '{{NOTICE_LIST}}': () => noticeList(publishedNotices(6)),
    '{{NOTICE_TICKER}}': () => noticeTicker(publishedNotices(5)),
  };
  for (const [key, make] of Object.entries(fill)) if (page.includes(key)) page = page.replace(key, () => make());
  for (const asset of ['assets/css/style.css', 'assets/js/main.js']) page = page.replace(`"${asset}"`, () => `"${versioned(asset)}"`);
  return page;
}

export async function saveContact(req, res) {
  if (rateLimited(req, 'contact', 10, 600)) {
    res.setHeader('Retry-After', '600');
    return sendJson(res, 429, { error: 'Too many messages. Please try again in 10 minutes.' });
  }
  const body = (await readBody(req, 32 * 1024)).toString('utf8');
  let data;
  if ((req.headers['content-type'] || '').startsWith('application/json')) {
    try { data = JSON.parse(body); } catch { throw new HttpError(400, 'Invalid request.'); }
  } else data = Object.fromEntries(new URLSearchParams(body));
  if (!data || typeof data !== 'object' || Array.isArray(data)) return sendJson(res, 400, { error: 'Invalid request.' });
  const [name, email, phone, topic, message] = ['name', 'email', 'phone', 'topic', 'message'].map((k) => text(data, k));
  if (length(name) < 3 || length(name) > 120 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || phone.length > 30 || (phone && !/^(\+?88)?01[3-9]\d{8}$/.test(phone.replace(/[\s-]/g, '')))
    || !TOPICS.includes(topic) || length(message) < 20 || length(message) > 5000) {
    return sendJson(res, 422, { error: 'Please check all fields. Use a name of 3–120 characters and a message of 20–5,000 characters.' });
  }
  database().prepare('INSERT INTO messages (name, email, phone, topic, message) VALUES (?, ?, ?, ?, ?)').run(name, email, phone, topic, message);
  sendJson(res, 201, { ok: true });
}
