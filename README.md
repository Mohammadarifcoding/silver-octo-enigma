# Khulna Polytechnic Institute website

The college website (plain HTML, CSS and JavaScript) with a small Node.js and SQLite backend and an admin dashboard. There are no packages to install: the server uses Node's built-in `http` and `node:sqlite` modules.

## Run locally

Needs **Node.js 24 or newer**. Check with `node --version`. Install with `winget install OpenJS.NodeJS.LTS` or `scoop install nodejs-lts`.

On Windows, double-click **start.bat**. Or run this from the project folder:

```powershell
node server.js        # or: pnpm start
```

Open http://localhost:8080. Sign in at http://localhost:8080/admin. Keep the terminal open; press Ctrl+C to stop. If port 8080 is busy, run `node server.js 8081`.

The included `.env` has the presentation login:

- Username: `admin`
- Password: `CollegeDemo2026!`

On first start the server creates `data/college.sqlite` with the nine departments and the sample notices. Once the account exists, change the password in **Account**; changing `.env` later does not reset it.

## Dashboard

- **Overview:** unread enquiries, notices on the website, departments, recent enquiries and the latest notices.
- **Enquiries:** messages from the contact page. Filter by unread, read or archived, search, read the full message, reply in Gmail (opens a filled-in Gmail message in a new tab), and mark as unread or archived. Opening an enquiry marks it as read. 20 per page.
- **Notices:** add, edit and delete notices. Each has a title (Bangla or English), a category (General, Admission, Exam, Academic, Event), a publish date, and an optional PDF/JPG/PNG attachment (up to 5 MB) or link. A live preview shows the notice as it will look on the website. A future date keeps it hidden until that day. Notices get a "New" tag for their first 7 days.
- **Departments:** edit names, code, group, description, labs, careers and yearly seats.
- **Account:** change the password. Other sessions are signed out.

## Where notices appear on the website

- **Notices page** (`notices.html`): the full table, with category filters and search.
- **Home page:** the scrolling "Latest" ticker (5 newest) and the notice board section (6 newest).

The HTML files contain `{{NOTICE_ROWS}}`, `{{NOTICE_LIST}}` and `{{NOTICE_TICKER}}` placeholders that the server fills from SQLite, the same way `{{DEPARTMENT_CARDS}}` works.

## Project layout

```
server.js            HTTP server: routes, static files, uploads, security headers
server/config.js     .env loading and constants
server/db.js         SQLite tables, upgrades and seed data
server/auth.js       sessions, CSRF tokens, rate limits
server/passwords.js  scrypt password hashing
server/public.js     fills the public pages; contact form API
server/admin.js      dashboard routes
server/views.js      dashboard HTML
server/notices.js    notice helpers shared by the website and dashboard
assets/css/admin.css dashboard styles
assets/js/admin.js   notice preview and delete confirmation
```

## Security

Passwords are hashed with scrypt. Sessions are stored in SQLite and use an HttpOnly, SameSite=Strict cookie limited to `/admin`, with a new session ID after sign-in, sign-out and password changes. Sessions end after 30 minutes idle or 8 hours. Every admin form checks a CSRF token, and POST requests from other sites are refused. Sign-in and password changes are limited to 8 tries per 15 minutes, and contact messages to 10 per 10 minutes; limits survive restarts. Uploads are checked by their content (PDF, PNG or JPG only), saved under random names in `data/uploads/notices`, and served only if a notice uses them.

Only `assets/`, the six HTML pages and uploaded notice files are served. `.env`, `data/`, `server/` and the tests are not reachable from the browser.

## Storage

`data/college.sqlite` holds departments, messages, notices, admin accounts, sessions and rate limits. `data/uploads/notices` holds notice attachments. Both are excluded from Git. Back up the whole `data` folder with the server stopped. Set `SQLITE_PATH` in `.env` to move it.

Databases from the earlier PHP version work as they are. On first start the admin password is reset to the one in `.env`, because Node cannot read PHP's bcrypt hashes; messages and departments are kept.

## Hosting

Run `node server.js` behind a reverse proxy (for example Nginx or Caddy) with HTTPS, and set `COOKIE_SECURE=true`. Set `HOST=0.0.0.0` if the proxy is on another machine. Use a persistent disk for `data`. Replace the demo password first.

## Downloadable copy

`python scripts/package.py` builds `downloads/college-website.zip` with the code, `.env`, a clean snapshot of the database and the notice uploads. Start the website once before packaging.

## Tests

`python tests/integration.py` (Python standard library only) starts the Node server on a temporary database and checks: data migration, contact validation, sign-in, CSRF, session rotation and expiry, sign-out, password changes, department edits, notice publishing with uploads, scheduling and deleting, escaping, private files, rate limits, inbox pagination, and every local link and anchor on the public pages.
