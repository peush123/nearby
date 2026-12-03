import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';

const hmac = (secret, d) => crypto.createHmac('sha256', secret).update(d).digest('hex');

// Fake Razorpay: records calls, returns plausible answers
function fakeFetch(calls) {
  return async (url, opts) => {
    calls.push({ url, body: opts?.body ? JSON.parse(opts.body) : null });
    if (url.endsWith('/orders')) return { ok: true, json: async () => ({ id: 'order_' + calls.length, amount: JSON.parse(opts.body).amount }) };
    if (url.includes('/refund')) return { ok: true, json: async () => ({ id: 'rfnd_1' }) };
    return { ok: true, json: async () => ({}) };
  };
}

async function setup(over = {}) {
  const calls = [];
  const cfg = loadConfig({ dbFile: ':memory:', seedSample: true, allowUnlicensed: true, requirePhoneVerified: true, rzp: { keyId: 'rzp_test_x', keySecret: 'secret123', webhookSecret: 'whsec' }, onlinePayments: true, bannedWords: ['badword'], ...over });
  const app = createApp(cfg, { fetch: fakeFetch(calls), db: openDb(':memory:') });
  await new Promise((r) => app.server.listen(0, r));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const client = () => {
    let cookie = '';
    const call = async (method, path, body, headers = {}) => {
      const r = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
      const sc = r.headers.getSetCookie?.() || [];
      for (const c of sc) cookie = c.startsWith('nb_session=;') || c.includes('Max-Age=0') ? '' : c.split(';')[0];
      const data = await r.json().catch(() => ({}));
      return { status: r.status, data, headers: r.headers, sc };
    };
    return { get: (p) => call('GET', p), post: (p, b, h) => call('POST', p, b ?? {}, h), patch: (p, b) => call('PATCH', p, b), del: (p, b) => call('DELETE', p, b) };
  };
  return { app, calls, client, cfg, close: () => app.close() };
}

let n = 0;
async function signedUp(s, { verify = true } = {}) {
  const c = s.client(); n++;
  const phone = '9' + String(100000000 + n);
  const r = await c.post('/auth/signup', { name: 'Test User', email: `u${n}@test.com`, phone, password: 'longenough1', acceptTerms: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  if (verify) {
    assert.equal((await c.post('/auth/phone/send-otp')).status, 200);
    const code = s.app.notify.log.filter((m) => m.type === 'sms').at(-1).text.match(/^(\d{6})/)[1];
    assert.equal((await c.post('/auth/phone/verify', { code })).status, 200);
  }
  return { c, email: `u${n}@test.com`, phone };
}

test('signup rules, cookie flags, login, logout, me', async () => {
  const s = await setup(); const c = s.client();
  const base = { name: 'Asha', email: 'a@b.com', phone: '9876543210', password: 'longenough1', acceptTerms: true };
  assert.equal((await c.post('/auth/signup', { ...base, acceptTerms: false })).status, 400);
  assert.equal((await c.post('/auth/signup', { ...base, password: 'short' })).status, 400);
  assert.equal((await c.post('/auth/signup', { ...base, phone: '12345' })).status, 400);
  const ok = await c.post('/auth/signup', base);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.token, undefined);               // no token in the body
  assert.match(ok.sc[0], /HttpOnly/); assert.match(ok.sc[0], /SameSite=Lax/);
  assert.equal((await c.get('/auth/me')).data.email, 'a@b.com');
  assert.equal((await c.post('/auth/signup', base)).status, 409);
  await c.post('/auth/logout'); assert.equal((await c.get('/auth/me')).status, 401);
  assert.equal((await c.post('/auth/login', { email: 'a@b.com', password: 'wrongpass1' })).status, 401);
  assert.equal((await c.post('/auth/login', { email: 'nobody@b.com', password: 'wrongpass1' })).status, 401);
  assert.equal((await c.post('/auth/login', { email: 'a@b.com', password: 'longenough1' })).status, 200);
  await s.close();
});

test('login is rate limited', async () => {
  const s = await setup(); const c = s.client();
  let last; for (let i = 0; i < 9; i++) last = await c.post('/auth/login', { email: 'x@y.com', password: 'whatever123' });
  assert.equal(last.status, 429); await s.close();
});

test('phone OTP: wrong code, attempts, success; orders blocked until verified', async () => {
  const s = await setup(); const { c } = await signedUp(s, { verify: false });
  const blocked = await c.post('/orders', { kind: 'Food', refId: 1, items: [{ id: 1, qty: 1 }], address: '12 Test Street', method: 'cod' });
  assert.equal(blocked.status, 403); assert.equal(blocked.data.code, 'PHONE_NOT_VERIFIED');
  await c.post('/auth/phone/send-otp');
  assert.equal((await c.post('/auth/phone/verify', { code: '000000' })).status, 400);
  const code = s.app.notify.log.filter((m) => m.type === 'sms').at(-1).text.slice(0, 6);
  const v = await c.post('/auth/phone/verify', { code });
  assert.equal(v.data.user.phoneVerified, true);
  assert.equal((await c.post('/auth/phone/send-otp')).data.alreadyVerified, true);
  await s.close();
});

test('forgot / reset password, sessions revoked', async () => {
  const s = await setup(); const { c, email } = await signedUp(s);
  assert.equal((await s.client().post('/auth/forgot', { email: 'nobody@x.com' })).status, 200);
  assert.equal((await s.client().post('/auth/forgot', { email })).status, 200);
  const token = s.app.notify.log.filter((m) => m.type === 'email').at(-1).html.match(/#reset\/([\w-]+)/)[1];
  assert.equal((await s.client().post('/auth/reset', { token: 'bogus', password: 'newpassword1' })).status, 400);
  assert.equal((await s.client().post('/auth/reset', { token, password: 'newpassword1' })).status, 200);
  assert.equal((await s.client().post('/auth/reset', { token, password: 'newpassword2' })).status, 400); // one use only
  assert.equal((await c.get('/auth/me')).status, 401);                                                    // old session gone
  assert.equal((await s.client().post('/auth/login', { email, password: 'newpassword1' })).status, 200);
  await s.close();
});

test('food order: server prices it, ignores browser amount, validates items', async () => {
  const s = await setup(); const { c } = await signedUp(s);
  const rests = (await c.get('/restaurants')).data;
  const r = rests[0]; const butter = r.menu[0]; const naan = r.menu[2];
  const o = await c.post('/orders', { kind: 'Food', refId: r.id, items: [{ id: butter.id, qty: 2 }, { id: naan.id, qty: 1 }], address: '12 Test Street', method: 'cod', amount: 1 });
  assert.equal(o.status, 200, JSON.stringify(o.data));
  assert.equal(o.data.amount, 280 * 2 + 50 + 30);       // items + delivery fee, never the browser's "1"
  assert.equal(o.data.status, 'Confirmed');
  assert.equal((await c.post('/orders', { kind: 'Food', refId: r.id, items: [{ id: 99999, qty: 1 }], address: '12 Test Street', method: 'cod' })).status, 400);
  assert.equal((await c.post('/orders', { kind: 'Food', refId: r.id, items: [{ id: butter.id, qty: -3 }], address: '12 Test Street', method: 'cod' })).status, 400);
  assert.equal((await c.post('/orders', { kind: 'Food', refId: r.id, items: [], address: '12 Test Street', method: 'cod' })).status, 400);
  assert.equal((await c.post('/orders', { kind: 'Food', refId: r.id, items: [{ id: butter.id, qty: 1 }], address: '12 Test Street', method: 'bitcoin' })).status, 400);
  assert.equal((await c.get('/orders')).data.length, 1);
  await s.close();
});

test('delivery area is checked on the server', async () => {
  const s = await setup(); const { c } = await signedUp(s);
  s.app.db.prepare('UPDATE restaurants SET lat = 12.9716, lng = 77.5946, radius_km = 6 WHERE id = 1').run();
  const body = { kind: 'Food', refId: 1, items: [{ id: 1, qty: 1 }], address: '12 Test Street', method: 'cod' };
  assert.equal((await c.post('/orders', { ...body, lat: 12.98, lng: 77.60 })).status, 200);           // about 1 km
  const far = await c.post('/orders', { ...body, lat: 13.2, lng: 77.9 });                              // about 45 km
  assert.equal(far.status, 400); assert.match(far.data.message, /outside the delivery area/);
  assert.equal((await c.post('/orders', { ...body, lat: 'abc', lng: 1 })).status, 400);
  await s.close();
  const s2 = await setup({ requireCoords: true }); const u2 = await signedUp(s2);
  s2.app.db.prepare('UPDATE restaurants SET lat = 12.9716, lng = 77.5946 WHERE id = 1').run();
  assert.equal((await u2.c.post('/orders', body)).status, 400);                                       // coordinates now mandatory
  await s2.close();
});

test('online payment: create, bad signature rejected, good signature confirms, webhook is idempotent', async () => {
  const s = await setup(); const { c } = await signedUp(s);
  const o = (await c.post('/orders', { kind: 'Service', refId: 1, slot: s.cfg.slots[0], address: '12 Test Street' })).data; // default method = online
  assert.equal(o.status, 'Pending payment');
  const p = await c.post('/payments/create', { orderId: o.id });
  assert.equal(p.status, 200);
  assert.equal(p.data.amount, 299 * 100);                     // rupees -> paise
  assert.equal(s.calls.at(-1).body.amount, 29900);
  assert.equal(p.data.keyId, 'rzp_test_x'); assert.equal(JSON.stringify(p.data).includes('secret123'), false);
  assert.equal((await c.post('/payments/create', { orderId: o.id })).data.rzpOrderId, p.data.rzpOrderId); // reused, not duplicated

  const bad = await c.post('/payments/verify', { orderId: o.id, razorpay_payment_id: 'pay_1', razorpay_signature: 'f'.repeat(64) });
  assert.equal(bad.status, 400);
  assert.equal((await c.get('/orders')).data[0].status, 'Pending payment');

  // a signature made with a rzp order id the browser invents must not work
  const forged = await c.post('/payments/verify', { orderId: o.id, razorpay_order_id: 'order_evil', razorpay_payment_id: 'pay_1', razorpay_signature: hmac('secret123', 'order_evil|pay_1') });
  assert.equal(forged.status, 400);

  const sig = hmac('secret123', `${p.data.rzpOrderId}|pay_1`);
  const good = await c.post('/payments/verify', { orderId: o.id, razorpay_payment_id: 'pay_1', razorpay_signature: sig });
  assert.equal(good.status, 200); assert.equal(good.data.status, 'Confirmed'); assert.equal(good.data.paymentStatus, 'paid');

  // webhook: bad signature rejected, good one accepted and harmless to repeat
  const ev = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: p.data.rzpOrderId, amount: 29900 } } } });
  const wh = (sig) => fetch(`http://127.0.0.1:${s.app.server.address().port}/payments/webhook`, { method: 'POST', headers: { 'x-razorpay-signature': sig, 'Content-Type': 'application/json' }, body: ev });
  assert.equal((await wh('0'.repeat(64))).status, 400);
  assert.equal((await wh(hmac('whsec', ev))).status, 200);
  assert.equal((await wh(hmac('whsec', ev))).status, 200);
  assert.equal((await c.get('/orders')).data[0].status, 'Confirmed');
  await s.close();
});

test('webhook alone confirms an order when the browser never came back', async () => {
  const s = await setup(); const { c } = await signedUp(s);
  const o = (await c.post('/orders', { kind: 'Service', refId: 2, slot: s.cfg.slots[0], address: '12 Test Street' })).data;
  const p = (await c.post('/payments/create', { orderId: o.id })).data;
  const ev = JSON.stringify({ event: 'order.paid', payload: { payment: { entity: { id: 'pay_9', order_id: p.rzpOrderId, amount: 9900 } } } });
  await fetch(`http://127.0.0.1:${s.app.server.address().port}/payments/webhook`, { method: 'POST', headers: { 'x-razorpay-signature': hmac('whsec', ev) }, body: ev });
  assert.equal((await c.get('/orders')).data[0].status, 'Confirmed');
  await s.close();
});

test('cancel: paid online order is refunded; cannot cancel once preparing; others cannot touch it', async () => {
  const s = await setup(); const { c } = await signedUp(s); const other = (await signedUp(s)).c;
  const o = (await c.post('/orders', { kind: 'Service', refId: 1, slot: s.cfg.slots[0], address: '12 Test Street' })).data;
  const p = (await c.post('/payments/create', { orderId: o.id })).data;
  await c.post('/payments/verify', { orderId: o.id, razorpay_payment_id: 'pay_7', razorpay_signature: hmac('secret123', `${p.rzpOrderId}|pay_7`) });
  assert.equal((await other.post(`/orders/${o.id}/cancel`)).status, 404);
  const x = await c.post(`/orders/${o.id}/cancel`);
  assert.equal(x.data.status, 'Cancelled'); assert.equal(x.data.paymentStatus, 'refunded');
  assert.ok(s.calls.some((k) => k.url.includes('/payments/pay_7/refund') && k.body.amount === 29900));
  assert.equal((await c.post(`/orders/${o.id}/cancel`)).status, 400);

  const f = (await c.post('/orders', { kind: 'Food', refId: 1, items: [{ id: 1, qty: 1 }], address: '12 Test Street', method: 'cod' })).data;
  s.app.db.prepare("UPDATE orders SET status='Preparing' WHERE id=?").run(f.id);
  assert.equal((await c.post(`/orders/${f.id}/cancel`)).status, 400);
  await s.close();
});

test('partner dashboard: role needed, valid transitions only, COD marked paid on completion', async () => {
  const s = await setup(); const { c } = await signedUp(s); const p = await signedUp(s);
  const o = (await c.post('/orders', { kind: 'Food', refId: 1, items: [{ id: 1, qty: 1 }], address: '12 Test Street', method: 'cod' })).data;
  assert.equal((await c.get('/partner/orders')).status, 403);
  assert.equal((await c.patch(`/orders/${o.id}/status`, { status: 'Completed' })).status, 403);
  s.app.db.prepare("UPDATE users SET role='partner' WHERE email=?").run(p.email);
  const list = (await p.c.get('/partner/orders')).data;
  assert.equal(list[0].customer, 'Test User'); assert.deepEqual(list[0].next, ['Preparing', 'Cancelled']);
  assert.equal((await p.c.patch(`/orders/${o.id}/status`, { status: 'Completed' })).status, 400); // cannot skip steps
  for (const st of ['Preparing', 'Out for delivery', 'Completed']) assert.equal((await p.c.patch(`/orders/${o.id}/status`, { status: st })).data.status, st);
  assert.equal((await c.get('/orders')).data[0].paymentStatus, 'paid');
  await s.close();
});

test('community: posts, likes, comments, report, block, delete, banned words, pagination', async () => {
  const s = await setup(); const a = (await signedUp(s)).c; const b = await signedUp(s);
  assert.equal((await s.client().post('/posts', { text: 'hi' })).status, 401);
  assert.equal((await a.post('/posts', { text: 'a badword here' })).status, 400);
  assert.equal((await a.post('/posts', { text: '   ' })).status, 400);
  const post = (await a.post('/posts', { text: '<b>Hello</b> neighbours' })).data;
  assert.equal(post.text, '<b>Hello</b> neighbours');   // stored as plain text; React escapes it on screen
  assert.equal((await b.c.post(`/posts/${post.id}/like`)).data.likes, 1);
  assert.equal((await b.c.post(`/posts/${post.id}/like`)).data.likes, 0);
  await b.c.post(`/posts/${post.id}/comments`, { text: 'Nice!' });
  const feed = (await b.c.get('/posts')).data; assert.equal(feed[0].comments, 1); assert.equal(feed[0].mine, false);
  assert.equal((await b.c.get(`/posts/${post.id}/comments`)).data[0].text, 'Nice!');
  assert.equal((await b.c.post(`/posts/${post.id}/report`, { reason: 'spam' })).status, 200);
  assert.equal((await b.c.del(`/posts/${post.id}`)).status, 404);        // cannot delete someone else's post
  await b.c.post(`/users/${post.userId}/block`);
  assert.equal((await b.c.get('/posts')).data.length, 0);                // blocked author hidden
  assert.equal((await a.get('/posts')).data.length, 1);
  for (let i = 0; i < 3; i++) await a.post('/posts', { text: 'p' + i });
  assert.equal((await a.get('/posts?limit=2')).data.length, 2);
  const last = (await a.get('/posts?limit=2')).data[1].id;
  assert.equal((await a.get(`/posts?limit=10&before=${last}`)).data.length, 2);
  assert.equal((await a.del(`/posts/${post.id}`)).status, 200);
  await s.close();
});

test('FSSAI: unlicensed restaurants hidden when not allowed; admin must supply a 14-digit licence', async () => {
  const s = await setup({ allowUnlicensed: false }); const { c, email } = await signedUp(s);
  assert.equal((await c.get('/restaurants')).data.length, 0);
  s.app.db.prepare("UPDATE users SET role='admin' WHERE email=?").run(email);
  assert.equal((await c.post('/admin/restaurants', { name: 'New Cafe', cuisine: 'Cafe', menu: [{ name: 'Tea', price: 20 }] })).status, 400);
  assert.equal((await c.post('/admin/restaurants', { name: 'New Cafe', cuisine: 'Cafe', fssaiLicense: '123', menu: [] })).status, 400);
  const made = await c.post('/admin/restaurants', { name: 'New Cafe', cuisine: 'Cafe', fssaiLicense: '12345678901234', menu: [{ name: 'Tea', price: 20 }] });
  assert.equal(made.status, 200);
  const list = (await c.get('/restaurants')).data;
  assert.equal(list.length, 1); assert.equal(list[0].fssaiLicense, '12345678901234');
  await s.close();
});

test('security: foreign Origin blocked, bad JSON, admin routes closed to customers, delete account', async () => {
  const s = await setup(); const { c, email } = await signedUp(s);
  assert.equal((await c.post('/posts', { text: 'x' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.post('/posts', { text: 'x' }, { Origin: 'http://localhost:5173' })).status, 200);
  assert.equal((await c.post('/admin/restaurants', { name: 'x' })).status, 403);
  const raw = await fetch(`http://127.0.0.1:${s.app.server.address().port}/auth/login`, { method: 'POST', body: '{nope' });
  assert.equal(raw.status, 400);
  const pre = await fetch(`http://127.0.0.1:${s.app.server.address().port}/orders`, { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } });
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-credentials'), 'true');

  const o = (await c.post('/orders', { kind: 'Food', refId: 1, items: [{ id: 1, qty: 1 }], address: '12 Test Street', method: 'cod' })).data;
  assert.equal((await c.del('/auth/me', { password: 'longenough1' })).status, 400);         // active order blocks deletion
  await c.post(`/orders/${o.id}/cancel`);
  assert.equal((await c.del('/auth/me', { password: 'wrong' })).status, 403);
  assert.equal((await c.del('/auth/me', { password: 'longenough1' })).status, 200);
  assert.equal((await c.get('/auth/me')).status, 401);
  assert.equal((await s.client().post('/auth/login', { email, password: 'longenough1' })).status, 401);
  await s.close();
});
