// Notice queries and formatting shared by the public pages and the dashboard.
import { NOTICE_CATEGORIES } from './config.js';
import { database } from './db.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const NEW_FOR_DAYS = 7;

/** Today's date as YYYY-MM-DD in the server's local time zone. */
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function noticeDate(iso) {
  const [y, m, d] = iso.split('-');
  return { day: d, month: MONTHS[+m - 1], year: y, full: `${d} ${MONTHS[+m - 1]} ${y}` };
}

/** Days since publication; negative for scheduled notices. */
export function noticeAge(iso) {
  return Math.round((Date.parse(today()) - Date.parse(iso)) / 86400000);
}
export const isNew = (notice) => { const age = noticeAge(notice.published_on); return age >= 0 && age < NEW_FOR_DAYS; };
export const isScheduled = (notice) => notice.published_on > today();

/** Where "View" goes: the uploaded file first, then the external link, else nowhere. */
export const noticeHref = (n) => (n.file ? `/uploads/notices/${n.file}` : n.link || '');
export const categoryLabel = (key) => NOTICE_CATEGORIES[key] ?? key;

export function publishedNotices(limit = -1) {
  return database().prepare('SELECT * FROM notices WHERE published_on <= ? ORDER BY published_on DESC, id DESC LIMIT ?').all(today(), limit);
}
