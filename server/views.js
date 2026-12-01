// Server-rendered admin pages. Every value goes through html`` so it is escaped.
import { statSync } from 'node:fs';
import { CATEGORIES, NOTICE_CATEGORIES, projectPath } from './config.js';
import { html, raw } from './http.js';
import { categoryLabel, isNew, isScheduled, noticeDate, noticeHref, today } from './notices.js';

/** Changes when the file changes, so browsers fetch the new copy instead of a cached one. */
const version = (file) => Math.floor(statSync(projectPath(file)).mtimeMs).toString(36);
const CSS = `/assets/css/admin.css?v=${version('assets/css/admin.css')}`;
const JS = `/assets/js/admin.js?v=${version('assets/js/admin.js')}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FONTS = 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Hind+Siliguri:wght@400;500&family=Public+Sans:wght@400;500;600&display=swap';

const ICONS = {
  overview: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM14 4v3h6V4zM4 20h6v-3H4z"/>',
  messages: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  notices: '<path d="M5 3h10l4 4v14H5z"/><path d="M14 3v5h5M9 12h6M9 16h6"/>',
  departments: '<path d="M4 21V8l8-5 8 5v13M2 21h20M9 21v-6h6v6"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
};
const icon = (name) => raw(`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`);

/** "2026-11-23 19:38:00" (UTC from SQLite) → a Date. */
const utc = (value) => new Date(value.replace(' ', 'T') + 'Z');
const two = (n) => String(n).padStart(2, '0');
function when(value) {
  const d = utc(value);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${sameYear ? '' : ` ${d.getFullYear()}`}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}
const isoLocal = (value) => { const d = utc(value); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

/** The signature: the public notice board's date chip, used for every dated item. */
function dateChip(iso) {
  const date = noticeDate(iso);
  return html`<time class="date-chip" datetime="${iso}"><b>${date.day}</b><span>${date.month}</span></time>`;
}
const csrf = (session) => html`<input type="hidden" name="csrf" value="${session.csrf}">`;
const query = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)).toString();

function head(title) {
  return html`<!DOCTYPE html>
<html lang="en"><head>
  <meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow"><title>${title} — KPI admin</title>
  <link rel="icon" href="/assets/img/kpi-logo.png">
  <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="${FONTS}"><link rel="stylesheet" href="${CSS}">
</head>`;
}

function flashes(ctx) {
  return html`${ctx.flash ? html`<p class="flash" role="status">${ctx.flash}</p>` : ''}${ctx.error ? html`<p class="flash error" role="alert">${ctx.error}</p>` : ''}`;
}

/* ---------- Sign-in ---------- */

export function loginPage(ctx) {
  return html`${head('Sign in')}
<body class="login-page">
<main class="login">
  <section class="login-board">
    <a class="login-brand" href="/"><img src="/assets/img/kpi-logo.png" width="56" height="56" alt=""><span>Khulna Polytechnic Institute<small>Website administration</small></span></a>
  </section>
  <section class="login-card" aria-labelledby="login-title">
    <h1 id="login-title">Sign in</h1>
    ${flashes(ctx)}
    <form method="post" action="/admin/login">
      ${csrf(ctx.session)}
      <label for="username">Username</label>
      <input id="username" name="username" autocomplete="username" value="${typeof ctx.form.username === 'string' ? ctx.form.username : ''}" required maxlength="60" autofocus>
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required maxlength="72">
      <button class="button primary full" type="submit">Sign in</button>
    </form>
  </section>
</main>
</body></html>`;
}

/* ---------- Dashboard shell ---------- */

const NAV = [
  ['overview', 'Overview', '/admin'],
  ['messages', 'Enquiries', '/admin/messages'],
  ['notices', 'Notices', '/admin/notices'],
  ['departments', 'Departments', '/admin/departments'],
  ['account', 'Account', '/admin/account'],
];
const TITLES = { overview: 'Overview', messages: 'Enquiries', notices: 'Notices', departments: 'Departments', account: 'Account' };

export function dashboardPage(ctx) {
  const body = { overview, messages, notices, departments, account }[ctx.page](ctx);
  const action = ctx.page === 'overview' || (ctx.page === 'notices' && !ctx.editing && !ctx.creating)
    ? html`<a class="button primary" href="/admin/notices?new">New notice</a>` : '';
  return html`${head(TITLES[ctx.page])}
<body class="dashboard">
<a class="skip-link" href="#main">Skip to content</a>
<aside class="sidebar">
  <a class="sidebar-brand" href="/admin"><img src="/assets/img/kpi-logo.png" width="36" height="36" alt=""><span>Khulna Polytechnic<small>Website admin</small></span></a>
  <nav aria-label="Admin">
    ${NAV.map(([key, label, href]) => html`<a href="${href}"${ctx.page === key ? raw(' aria-current="page"') : ''}>${icon(key)}<span>${label}</span>${key === 'messages' && ctx.counts?.unread ? html`<b class="nav-count" aria-label="${ctx.counts.unread} unread">${ctx.counts.unread}</b>` : ''}</a>`)}
  </nav>
  <div class="sidebar-foot">
    <a class="website-link" href="/" target="_blank" rel="noopener">Open website ${icon('external')}</a>
    <form method="post" action="/admin/logout">${csrf(ctx.session)}<span class="signed-in">Signed in as <b>${ctx.admin.username}</b></span><button class="link-button" type="submit">Sign out</button></form>
  </div>
</aside>
<main id="main" class="workspace">
  <header class="page-head"><h1>${TITLES[ctx.page]}</h1>${action}</header>
  ${flashes(ctx)}
  ${body}
</main>
<script src="${JS}" defer></script>
</body></html>`;
}

/* ---------- Overview ---------- */

function overview(ctx) {
  return html`
  <dl class="figures">
    <div><dt>Unread enquiries</dt><dd><a href="/admin/messages?status=unread">${ctx.counts.unread}</a></dd></div>
    <div><dt>Notices on the website</dt><dd><a href="/admin/notices">${ctx.noticeCount}</a></dd></div>
    <div><dt>Departments</dt><dd><a href="/admin/departments">${ctx.departments.length}</a></dd></div>
  </dl>
  <div class="overview-grid">
    <section class="block" aria-labelledby="recent-title">
      <div class="block-head"><h2 id="recent-title">Recent enquiries</h2><a class="text-link" href="/admin/messages">All enquiries</a></div>
      ${ctx.recent.length ? html`<ul class="rows">${ctx.recent.map((m) => html`<li><a class="row${m.status === 'unread' ? ' unread' : ''}" href="/admin/messages?view=${m.id}">${dateChip(isoLocal(m.created_at))}<span class="row-main"><strong>${m.name}</strong><span class="row-sub">${m.topic} — ${m.message}</span></span>${m.status === 'unread' ? html`<span class="state unread">Unread</span>` : ''}</a></li>`)}</ul>`
        : html`<p class="empty">No enquiries yet. Messages sent from the contact page appear here.</p>`}
    </section>
    <section class="block" aria-labelledby="notices-title">
      <div class="block-head"><h2 id="notices-title">Latest notices</h2><a class="text-link" href="/admin/notices">Manage notices</a></div>
      ${ctx.notices.length ? html`<ul class="rows">${ctx.notices.map((n) => html`<li><a class="row" href="/admin/notices?edit=${n.id}">${dateChip(n.published_on)}<span class="row-main"><span class="bn">${n.title}</span><span class="row-sub">${categoryLabel(n.category)}${isScheduled(n) ? ' — scheduled' : ''}</span></span></a></li>`)}</ul>`
        : html`<p class="empty">No notices yet. <a class="text-link" href="/admin/notices?new">Post the first one</a></p>`}
    </section>
  </div>`;
}

/* ---------- Enquiries ---------- */

function messages(ctx) {
  const { q, filter, selected } = ctx;
  const tabs = [['', 'All'], ['unread', 'Unread'], ['read', 'Read'], ['archived', 'Archived']];
  const statusLabel = { unread: 'Unread', read: 'Read', archived: 'Archived' };
  const actions = !selected ? [] : selected.status === 'unread' ? [['read', 'Mark as read'], ['archived', 'Archive']]
    : selected.status === 'read' ? [['unread', 'Mark as unread'], ['archived', 'Archive']] : [['read', 'Move back to inbox']];
  return html`
  <div class="toolbar">
    <nav class="tabs" aria-label="Filter enquiries">${tabs.map(([value, label]) => html`<a href="/admin/messages?${query({ status: value, q })}"${filter === value ? raw(' aria-current="page"') : ''}>${label}</a>`)}</nav>
    <form class="search" method="get" action="/admin/messages" role="search">${icon('search')}<label class="sr-only" for="message-search">Search enquiries</label><input id="message-search" name="q" type="search" placeholder="Search" value="${q}" maxlength="200">${filter ? html`<input type="hidden" name="status" value="${filter}">` : ''}</form>
  </div>
  <div class="inbox">
    <section class="inbox-list" aria-label="Enquiries">
      <p class="list-count">${ctx.messageCount} ${ctx.messageCount === 1 ? 'enquiry' : 'enquiries'}${q ? html` matching “${q}”` : ''}</p>
      ${ctx.messages.map((m) => html`<a class="inbox-item ${m.status}" href="/admin/messages?${query({ view: m.id, q, status: filter, page: ctx.number > 1 ? ctx.number : '' })}"${selected && selected.id === m.id ? raw(' aria-current="true"') : ''}>
        <span class="inbox-top"><strong>${m.name}</strong><time datetime="${utc(m.created_at).toISOString()}">${when(m.created_at)}</time></span>
        <span class="inbox-topic">${m.topic}</span><span class="inbox-snippet">${m.message}</span></a>`)}
      ${ctx.messages.length ? '' : html`<p class="empty">No messages found. Try another search or filter.</p>`}
      ${ctx.totalPages > 1 ? html`<nav class="pagination" aria-label="Pages">${ctx.number > 1 ? html`<a class="text-link" href="?${query({ q, status: filter, page: ctx.number - 1 })}">Newer</a>` : html`<span></span>`}<span>Page ${ctx.number} of ${ctx.totalPages}</span>${ctx.number < ctx.totalPages ? html`<a class="text-link" href="?${query({ q, status: filter, page: ctx.number + 1 })}">Older</a>` : html`<span></span>`}</nav>` : ''}
    </section>
    <article class="message" aria-label="Enquiry">
      ${selected ? html`
        <p class="message-state ${selected.status}">${statusLabel[selected.status]}, received ${when(selected.created_at)}</p>
        <h2>${selected.topic}</h2>
        <p class="sender"><strong>${selected.name}</strong> <a href="mailto:${selected.email}">${selected.email}</a>${selected.phone ? html` <a href="tel:${selected.phone}">${selected.phone}</a>` : ''}</p>
        <p class="message-body">${selected.message}</p>
        <div class="message-actions">
          <a class="button primary" href="https://mail.google.com/mail/?${query({ view: 'cm', fs: 1, to: selected.email, su: `Re: ${selected.topic}` })}" target="_blank" rel="noopener">Reply in Gmail</a>
          ${actions.map(([status, label]) => html`<form method="post" action="/admin/messages">${csrf(ctx.session)}<input type="hidden" name="id" value="${selected.id}"><input type="hidden" name="status" value="${status}"><button class="button secondary">${label}</button></form>`)}
        </div>`
        : html`<p class="empty">Select an enquiry to read it.</p>`}
    </article>
  </div>`;
}

/* ---------- Notices ---------- */

function noticeForm(ctx) {
  const n = ctx.editing || { title: '', category: 'general', published_on: today(), link: '' };
  const editing = Boolean(n.id);
  const date = noticeDate(/^\d{4}-\d{2}-\d{2}$/.test(n.published_on) ? n.published_on : today());
  return html`
  <section class="block notice-editor" aria-labelledby="editor-title">
    <div class="block-head"><h2 id="editor-title">${editing ? 'Edit notice' : 'New notice'}</h2><a class="text-link" href="/admin/notices">Cancel</a></div>
    <div class="editor-grid">
      <form method="post" action="/admin/notices" enctype="multipart/form-data" data-notice-form>
        ${csrf(ctx.session)}${editing ? html`<input type="hidden" name="id" value="${n.id}">` : ''}
        <label for="notice-title">Title</label>
        <textarea id="notice-title" name="title" rows="2" minlength="3" maxlength="300" required class="bn">${n.title}</textarea>
        <div class="field-row">
          <div><label for="notice-category">Category</label><select id="notice-category" name="category">${Object.entries(NOTICE_CATEGORIES).map(([value, label]) => html`<option value="${value}"${n.category === value ? raw(' selected') : ''}>${label}</option>`)}</select></div>
          <div><label for="notice-date">Publish date</label><input id="notice-date" name="published_on" type="date" value="${n.published_on}" required></div>
        </div>
        <label for="notice-file">Attachment <span class="optional">PDF, JPG or PNG, up to 5 MB</span></label>
        ${n.file ? html`<p class="current-file">${icon('file')}<a href="${noticeHref(n)}" target="_blank" rel="noopener">${n.file_name || 'Current file'}</a><label class="check"><input type="checkbox" name="remove_file"> Remove</label></p>` : ''}
        <input id="notice-file" name="file" type="file" accept="application/pdf,image/png,image/jpeg">
        <label for="notice-link">Or a link <span class="optional">used when there is no attachment</span></label>
        <input id="notice-link" name="link" type="url" inputmode="url" placeholder="https://" value="${n.link}" maxlength="500">
        <p class="hint">A future date keeps the notice hidden until that day. Notices show a “New” tag for their first 7 days.</p>
        <div class="form-actions"><button class="button primary">${editing ? 'Save notice' : 'Publish notice'}</button></div>
      </form>
      <figure class="preview" aria-label="Preview">
        <figcaption>On the website</figcaption>
        <div class="public-notice">
          <span class="public-chip"><b data-preview-day>${date.day}</b><span data-preview-month>${date.month}</span></span>
          <span><span class="public-title bn" data-preview-title>${n.title || 'The notice title appears here'}</span>
          <span class="public-meta"><span class="public-tag new" data-preview-new>New</span><span class="public-tag" data-preview-tag data-category="${n.category}">${categoryLabel(n.category)}</span></span></span>
        </div>
        <p class="hint" data-preview-when></p>
      </figure>
    </div>
  </section>`;
}

function notices(ctx) {
  const list = ctx.notices;
  return html`
  ${ctx.editing || ctx.creating ? noticeForm(ctx) : ''}
  <section class="block" aria-labelledby="list-title">
    <div class="block-head"><h2 id="list-title">All notices <span class="count">${list.length}</span></h2><a class="text-link" href="/notices.html" target="_blank" rel="noopener">View notice board</a></div>
    ${list.length ? html`<ul class="rows notice-rows">${list.map((n) => html`<li class="row">
      ${dateChip(n.published_on)}
      <span class="row-main"><span class="bn">${n.title}</span><span class="row-sub">${categoryLabel(n.category)}${isScheduled(n) ? html` — <b class="state">scheduled</b>` : isNew(n) ? ' — new' : ''}</span></span>
      <span class="row-file">${n.file ? html`<a href="${noticeHref(n)}" target="_blank" rel="noopener">${icon('file')}${n.file_name || 'File'}</a>` : n.link ? html`<a href="${n.link}" target="_blank" rel="noopener">${icon('link')}Link</a>` : ''}</span>
      <span class="row-actions"><a class="button secondary small" href="/admin/notices?edit=${n.id}">Edit<span class="sr-only"> notice ${n.id}</span></a>
      <form method="post" action="/admin/notices/delete" data-confirm="Delete this notice? It will be removed from the website.">${csrf(ctx.session)}<input type="hidden" name="id" value="${n.id}"><button class="button danger small">Delete<span class="sr-only"> notice ${n.id}</span></button></form></span>
    </li>`)}</ul>`
      : html`<p class="empty">No notices yet. <a class="text-link" href="/admin/notices?new">Post the first one</a></p>`}
  </section>`;
}

/* ---------- Departments ---------- */

function departments(ctx) {
  const d = ctx.editing;
  if (d) {
    return html`
  <section class="block" aria-labelledby="edit-title">
    <div class="block-head"><h2 id="edit-title">${d.name}</h2><a class="text-link" href="/admin/departments">Back to departments</a></div>
    <form class="stack-form" method="post" action="/admin/departments">${csrf(ctx.session)}<input type="hidden" name="id" value="${d.id}">
      <div class="field-row"><div><label for="department-name">Name</label><input id="department-name" name="name" value="${d.name}" minlength="3" maxlength="150" required></div>
      <div><label for="department-name-bn">Bangla name</label><input id="department-name-bn" class="bn" name="name_bn" value="${d.name_bn}" maxlength="150"></div></div>
      <div class="field-row three"><div><label for="department-code">Code</label><input id="department-code" name="code" value="${d.code}" pattern="[A-Za-z0-9-]{2,12}" required></div>
      <div><label for="department-category">Group</label><select id="department-category" name="category">${Object.entries(CATEGORIES).map(([value, label]) => html`<option value="${value}"${d.category === value ? raw(' selected') : ''}>${label}</option>`)}</select></div>
      <div><label for="department-seats">Seats a year <span class="optional">split across 2 shifts</span></label><input id="department-seats" name="seats" type="number" value="${d.seats}" min="0" max="10000" step="2" required></div></div>
      <label for="department-description">Description</label><textarea id="department-description" name="description" rows="5" minlength="20" maxlength="2000" required>${d.description}</textarea>
      <div class="field-row"><div><label for="department-labs">Labs <span class="optional">one per line, up to 12</span></label><textarea id="department-labs" name="labs" rows="5" maxlength="1500">${JSON.parse(d.labs).join('\n')}</textarea></div>
      <div><label for="department-careers">Careers</label><textarea id="department-careers" name="careers" rows="5" maxlength="500">${d.careers}</textarea></div></div>
      <div class="form-actions"><button class="button primary">Save department</button><a class="button secondary" href="/admin/departments">Cancel</a></div>
    </form>
  </section>`;
  }
  return html`
  <section class="block">
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Department</th><th>Code</th><th>Group</th><th class="num">Seats a year</th><th><span class="sr-only">Edit</span></th></tr></thead>
      <tbody>${ctx.departments.map((row) => html`<tr>
        <td><span class="dept"><img src="/${row.image}" alt="" width="48" height="36" loading="lazy"><span><strong>${row.name}</strong><small class="bn">${row.name_bn}</small></span></span></td>
        <td>${row.code}</td><td>${CATEGORIES[row.category] ?? row.category}</td><td class="num">${row.seats}</td>
        <td class="end"><a class="button secondary small" href="/admin/departments?edit=${row.id}">Edit<span class="sr-only"> ${row.name}</span></a></td></tr>`)}</tbody>
    </table></div>
  </section>`;
}

/* ---------- Account ---------- */

function account(ctx) {
  return html`
  <div class="account">
    <section class="block" aria-labelledby="password-title">
      <h2 id="password-title">Change password</h2>
      <form class="stack-form" method="post" action="/admin/account">${csrf(ctx.session)}
        <label for="current-password">Current password</label><input id="current-password" name="current_password" type="password" autocomplete="current-password" required maxlength="72">
        <label for="new-password">New password <span class="optional">12 to 72 characters</span></label><input id="new-password" name="new_password" type="password" autocomplete="new-password" minlength="12" maxlength="72" required>
        <label for="confirm-password">Repeat new password</label><input id="confirm-password" name="confirm_password" type="password" autocomplete="new-password" minlength="12" maxlength="72" required>
        <p class="hint">Changing the password signs you out on every other device.</p>
        <div class="form-actions"><button class="button primary">Change password</button></div>
      </form>
    </section>
  </div>`;
}
