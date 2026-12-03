// Tiny HTTP toolkit: router, JSON body, cookies, CORS, rate limits. Built only on node:http.
export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

export function createRouter() {
  const routes = [];
  const add = (method, pattern, handler, opts = {}) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    routes.push({ method, re, keys, handler, opts });
  };
  const find = (method, pathname) => {
    let pathMatched = false;
    for (const r of routes) {
      const m = r.re.exec(pathname);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params };
    }
    return { pathMatched };
  };
  return { add, find, get: (p, h, o) => add('GET', p, h, o), post: (p, h, o) => add('POST', p, h, o), patch: (p, h, o) => add('PATCH', p, h, o), del: (p, h, o) => add('DELETE', p, h, o) };
}

export async function readBody(req, limit = 100 * 1024) {
  const chunks = []; let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Request is too large.');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore */ } }
  }
  return out;
}

export function cookieString(name, value, { maxAge, secure, sameSite = 'lax' } = {}) {
  const s = sameSite.charAt(0).toUpperCase() + sameSite.slice(1);
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=${s}${secure ? '; Secure' : ''}${maxAge !== undefined ? `; Max-Age=${maxAge}` : ''}`;
}

// Simple in-memory limiter (fine for one server process; use Redis if you run several).
export function createLimiter() {
  const hits = new Map();
  const timer = setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some((t) => now - t < 3600e3)) hits.delete(k); }, 600e3);
  timer.unref();
  return (key, max, windowMs) => {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) { hits.set(key, arr); throw new HttpError(429, 'Too many attempts. Please wait a while and try again.'); }
    arr.push(now); hits.set(key, arr);
  };
}
