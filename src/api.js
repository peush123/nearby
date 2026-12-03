// =====================================================================
//  src/api.js  —  THE ONLY FILE THAT TALKS TO YOUR BACKEND
//  The server lives in /server (see README). Login uses an httpOnly cookie that
//  JavaScript cannot read, so there is no token handling here.
//  VITE_API_URL: leave empty when the website and API share one address
//  (local development uses a proxy, or SERVE_STATIC=true on the server).
// =====================================================================
const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

async function http(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(API_URL + path, {
      method, credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Error('Cannot reach the server. Check your internet connection and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.message || 'Something went wrong. Please try again.'); err.status = res.status; err.code = data.code; throw err; }
  return data;
}
const post = (path, body = {}) => http(path, { method: 'POST', body });

// ===================== AUTH =====================
export const auth = {
  async me() { try { return await http('/auth/me'); } catch { return null; } },   // 401 = not signed in
  signUp: async (d) => (await post('/auth/signup', d)).user,
  signIn: async (d) => (await post('/auth/login', d)).user,
  signOut: async () => { try { await post('/auth/logout'); } catch { /* ignore */ } },
  deleteAccount: (password) => http('/auth/me', { method: 'DELETE', body: { password } }),
  sendOtp: () => post('/auth/phone/send-otp'),
  verifyOtp: async (code) => (await post('/auth/phone/verify', { code })).user,
  forgot: (email) => post('/auth/forgot', { email }),
  reset: (token, password) => post('/auth/reset', { token, password }),
};

// ===================== CATALOG =====================
export const catalog = {
  config: () => http('/config'),            // { onlinePayments, allowCod, requirePhoneVerified, slots }
  restaurants: () => http('/restaurants'),  // [{ id, name, cuisine, eta, e, imageUrl, fssaiLicense, deliveryFee, menu: [{ id, name, price }] }]
  services: () => http('/services'),
};

// ===================== COMMUNITY =====================
export const community = {
  posts: (before) => http('/posts?limit=20' + (before ? `&before=${before}` : '')),
  create: (text) => post('/posts', { text }),
  remove: (id) => http(`/posts/${id}`, { method: 'DELETE' }),
  toggleLike: (id) => post(`/posts/${id}/like`),
  comments: (id) => http(`/posts/${id}/comments`),
  addComment: (id, text) => post(`/posts/${id}/comments`, { text }),
  report: (id, reason) => post(`/posts/${id}/report`, { reason }),
  block: (userId) => post(`/users/${userId}/block`),
};

// ===================== ORDERS + PAYMENTS =====================
// The SERVER works out the price from refId/items. Anything price-like sent from here is ignored.
export const orders = {
  list: () => http('/orders'),
  create: (o) => post('/orders', o),        // { kind, refId, items:[{id,qty}] | slot, address, lat, lng, method }
  cancel: (id) => post(`/orders/${id}/cancel`),
};
export const payments = {
  create: (orderId) => post('/payments/create', { orderId }),
  verify: (d) => post('/payments/verify', d),
};

// ===================== PARTNERS (restaurant / provider / rider dashboard) =====================
export const partner = {
  orders: () => http('/partner/orders'),
  setStatus: (id, status) => http(`/orders/${id}/status`, { method: 'PATCH', body: { status } }),
};
