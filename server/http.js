// Small helpers for Node's http module: escaping, responses, cookies and request bodies.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
export const e = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** Tagged template for HTML: values are escaped unless wrapped with raw(). Arrays are joined. */
export class Raw { constructor(value) { this.value = value; } toString() { return this.value; } }
export const raw = (value) => new Raw(String(value ?? ''));
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((value, i) => {
    const part = (v) => (v instanceof Raw ? v.value : v === false || v === null || v === undefined ? '' : e(v));
    out += (Array.isArray(value) ? value.map(part).join('') : part(value)) + strings[i + 1];
  });
  return raw(out);
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function send(res, status, body, type = 'text/html; charset=utf-8') {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.end(res.req.method === 'HEAD' ? undefined : String(body));
}
export const sendJson = (res, status, data) => send(res, status, JSON.stringify(data), 'application/json; charset=utf-8');
export function redirect(res, location) {
  res.statusCode = 303;
  res.setHeader('Location', location);
  res.end();
}

export function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) out[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim());
  }
  return out;
}

/** Reads the request body into a Buffer, refusing anything over the limit. */
export function readBody(req, limit) {
  if (Number(req.headers['content-length'] || 0) > limit) return Promise.reject(new HttpError(413, 'Request is too large.'));
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new HttpError(413, 'Request is too large.')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** Returns form fields as a plain object of strings; uploaded files stay as File objects. */
export async function readForm(req, limit = 32 * 1024) {
  const body = await readBody(req, limit);
  const type = req.headers['content-type'] || '';
  if (type.startsWith('multipart/form-data')) {
    let form;
    try { form = await new Response(body, { headers: { 'content-type': type } }).formData(); }
    catch { throw new HttpError(400, 'Invalid form data.'); }
    const out = {};
    for (const [key, value] of form) out[key] = value;
    return out;
  }
  return Object.fromEntries(new URLSearchParams(body.toString('utf8')));
}

export const text = (data, key) => (typeof data?.[key] === 'string' ? data[key].trim() : '');
export const length = (value) => [...value].length;
