import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { openDb, tx, seedSample } from './db.js';
import { createRouter, createLimiter, readBody, parseCookies, cookieString, HttpError } from './http.js';
import { sha256, randomToken, randomCode, safeEqual, hashPassword, verifyPassword } from './security.js';
import { priceFood, checkDeliveryArea } from './pricing.js';
import { createRazorpay } from './payments.js';
import { createNotifier } from './notify.js';

const SESSION_DAYS = 7;
const COOKIE = 'nb_session';
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^[6-9]\d{9}$/;
const ACTIVE = ['Pending payment', 'Confirmed', 'Preparing', 'Out for delivery', 'On the way'];
// Which status a partner (restaurant / provider / rider) may move an order to.
const FLOW = {
  Food: { Confirmed: ['Preparing', 'Cancelled'], Preparing: ['Out for delivery', 'Cancelled'], 'Out for delivery': ['Completed'] },
  Service: { Confirmed: ['On the way', 'Cancelled'], 'On the way': ['Completed'] },
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain' };

const now = () => new Date().toISOString();
const plus = (ms) => new Date(Date.now() + ms).toISOString();
const bad = (m, code) => new HttpError(400, m, code);
const clean = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();

function str(v, label, min, max) {
  const s = clean(v);
  if (s.length < min || s.length > max) throw bad(`${label} must be ${min}-${max} characters.`);
  return s;
}
const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
function coordsOf(body) {
  const lat = num(body.lat), lng = num(body.lng);
  if (lat === null && lng === null) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw bad('Invalid map location.');
  return { lat, lng };
}

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, phoneVerified: !!u.phone_verified, role: u.role });

function publicOrder(o) {
  return {
    id: o.id, kind: o.kind, title: o.title, detail: o.detail, amount: o.amount, deliveryFee: o.delivery_fee, place: o.address, eta: o.eta,
    status: o.status, method: o.method, paymentStatus: o.payment_status, createdAt: o.created_at,
    canCancel: ['Pending payment', 'Confirmed'].includes(o.status),
    canPay: o.status === 'Pending payment' && o.method === 'online',
  };
}

export function createApp(cfg, deps = {}) {
  const db = deps.db || openDb(cfg.dbFile);
  if (cfg.seedSample) seedSample(db);
  const rzp = createRazorpay(cfg, deps.fetch || fetch);
  const notify = deps.notifier || createNotifier(cfg, deps.fetch || fetch);
  const limit = createLimiter();
  const router = createRouter();
  const q = (sql) => db.prepare(sql);

  // ---------- small helpers ----------
  const need = (ctx) => { if (!ctx.user) throw new HttpError(401, 'Please sign in first.'); return ctx.user; };
  const needRole = (ctx, ...roles) => { const u = need(ctx); if (!roles.includes(u.role)) throw new HttpError(403, 'You do not have access to this.'); return u; };
  const needVerified = (ctx) => {
    const u = need(ctx);
    if (cfg.requirePhoneVerified && !u.phone_verified) throw new HttpError(403, 'Please verify your mobile number first.', 'PHONE_NOT_VERIFIED');
    return u;
  };
  const getOrder = (id, userId) => q('SELECT * FROM orders WHERE id = ?' + (userId ? ' AND user_id = ?' : '')).get(...(userId ? [id, userId] : [id]));
  const startSession = (ctx, userId) => {
    const token = randomToken();
    q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(sha256(token), userId, plus(SESSION_DAYS * 864e5));
    ctx.setCookies.push(cookieString(COOKIE, token, { maxAge: SESSION_DAYS * 86400, secure: cfg.cookieSecure, sameSite: cfg.cookieSameSite }));
  };
  const endCookie = (ctx) => ctx.setCookies.push(cookieString(COOKIE, '', { maxAge: 0, secure: cfg.cookieSecure, sameSite: cfg.cookieSameSite }));
  const restaurantVisible = (r) => r.active && (cfg.allowUnlicensed || r.fssai_license);

  async function refundIfPaid(order) {
    if (order.payment_status !== 'paid' || order.method !== 'online' || !order.rzp_payment_id) return;
    try { await rzp.refund(order.rzp_payment_id, order.amount); q("UPDATE orders SET payment_status='refunded', updated_at=? WHERE id=?").run(now(), order.id); }
    catch (e) { console.error('Refund failed for order', order.id, e.message); q("UPDATE orders SET payment_status='refund_pending', updated_at=? WHERE id=?").run(now(), order.id); }
  }
  // Called after a payment is confirmed (checkout verify or webhook). Safe to call twice.
  async function onPaymentCaptured(order, paymentId) {
    if (order.status === 'Pending payment') {
      q("UPDATE orders SET status='Confirmed', payment_status='paid', rzp_payment_id=?, updated_at=? WHERE id=? AND status='Pending payment'").run(paymentId, now(), order.id);
    } else if (order.payment_status !== 'paid' && order.status === 'Cancelled') {
      // customer cancelled, then the payment arrived: record it and refund it
      q("UPDATE orders SET payment_status='paid', rzp_payment_id=?, updated_at=? WHERE id=?").run(paymentId, now(), order.id);
      await refundIfPaid(getOrder(order.id));
    }
    return getOrder(order.id);
  }

  // =============== PUBLIC ===============
  router.get('/health', () => ({ ok: true }));
  router.get('/config', () => ({ onlinePayments: cfg.onlinePayments, allowCod: cfg.allowCod, requirePhoneVerified: cfg.requirePhoneVerified, slots: cfg.slots }));

  // =============== AUTH ===============
  router.post('/auth/signup', async (ctx) => {
    limit('signup:' + ctx.ip, 10, 3600e3);
    const b = ctx.body;
    const name = str(b.name, 'Name', 2, 80);
    const email = clean(b.email).toLowerCase();
    const phone = clean(b.phone);
    const password = String(b.password ?? '');
    if (!EMAIL_RE.test(email) || email.length > 200) throw bad('Enter a valid email address.');
    if (!PHONE_RE.test(phone)) throw bad('Enter a valid 10-digit mobile number.');
    if (password.length < 8 || password.length > 128) throw bad('Password must be 8-128 characters.');
    if (b.acceptTerms !== true) throw bad('Please accept the Terms and Privacy Policy.');
    if (q('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'This email is already registered. Please sign in.');
    if (q('SELECT 1 FROM users WHERE phone = ?').get(phone)) throw new HttpError(409, 'This mobile number is already registered. Please sign in.');
    const hash = await hashPassword(password);
    const id = q('INSERT INTO users (name, email, phone, password_hash, terms_accepted_at, created_at) VALUES (?,?,?,?,?,?)').run(name, email, phone, hash, now(), now()).lastInsertRowid;
    startSession(ctx, id);
    return { user: publicUser(q('SELECT * FROM users WHERE id = ?').get(id)) };
  });

  const DUMMY_HASH = 'scrypt$32768$8$3$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');
  router.post('/auth/login', async (ctx) => {
    const email = clean(ctx.body.email).toLowerCase();
    limit('login-ip:' + ctx.ip, 30, 900e3);
    limit('login:' + email, 8, 900e3);
    const u = q('SELECT * FROM users WHERE email = ?').get(email);
    const ok = await verifyPassword(String(ctx.body.password ?? ''), u ? u.password_hash : DUMMY_HASH); // same work whether or not the email exists
    if (!u || !ok) throw new HttpError(401, 'Incorrect email or password.');
    startSession(ctx, u.id);
    return { user: publicUser(u) };
  });

  router.post('/auth/logout', (ctx) => {
    const t = parseCookies(ctx.req.headers.cookie)[COOKIE];
    if (t) q('DELETE FROM sessions WHERE token_hash = ?').run(sha256(t));
    endCookie(ctx);
    return { ok: true };
  });

  router.get('/auth/me', (ctx) => publicUser(need(ctx)));

  router.del('/auth/me', async (ctx) => {
    const u = need(ctx);
    if (!(await verifyPassword(String(ctx.body.password ?? ''), u.password_hash))) throw new HttpError(403, 'Incorrect password.');
    const ph = ACTIVE.map(() => '?').join(',');
    if (q(`SELECT 1 FROM orders WHERE user_id = ? AND status IN (${ph})`).get(u.id, ...ACTIVE)) throw bad('You still have an active order. Please wait until it is completed or cancel it first.');
    // Personal data is removed. Order rows stay (anonymised user) because tax and refund records must be kept.
    tx(db, () => {
      for (const t of ['sessions', 'otps', 'resets', 'posts', 'comments', 'likes', 'reports']) q(`DELETE FROM ${t} WHERE user_id = ?`).run(u.id);
      q('DELETE FROM blocks WHERE user_id = ? OR blocked_id = ?').run(u.id, u.id);
      q("UPDATE users SET name='Deleted user', email=?, phone=NULL, password_hash=?, role='customer', phone_verified=0 WHERE id=?").run(`deleted-${u.id}@deleted.invalid`, 'deleted', u.id);
    });
    endCookie(ctx);
    return { ok: true };
  });

  router.post('/auth/phone/send-otp', async (ctx) => {
    const u = need(ctx);
    if (u.phone_verified) return { ok: true, alreadyVerified: true };
    limit('otp:' + u.id, 5, 3600e3);
    const prev = q('SELECT sent_at FROM otps WHERE user_id = ?').get(u.id);
    if (prev && Date.now() - Date.parse(prev.sent_at) < 30e3) throw new HttpError(429, 'Please wait 30 seconds before asking for another code.');
    const code = randomCode();
    q('INSERT OR REPLACE INTO otps (user_id, code_hash, expires_at, attempts, sent_at) VALUES (?,?,?,0,?)').run(u.id, sha256(`${u.id}:${code}`), plus(10 * 60e3), now());
    try { await notify.sms(u.phone, `${code} is your ${cfg.brand} verification code. It is valid for 10 minutes.`); }
    catch (e) { console.error('SMS failed:', e.message); throw new HttpError(502, 'Could not send the code right now. Please try again later.'); }
    return { ok: true };
  });

  router.post('/auth/phone/verify', (ctx) => {
    const u = need(ctx);
    const o = q('SELECT * FROM otps WHERE user_id = ?').get(u.id);
    if (!o || Date.parse(o.expires_at) < Date.now()) throw bad('This code has expired. Please request a new one.');
    if (o.attempts >= 5) { q('DELETE FROM otps WHERE user_id = ?').run(u.id); throw bad('Too many wrong attempts. Please request a new code.'); }
    q('UPDATE otps SET attempts = attempts + 1 WHERE user_id = ?').run(u.id);
    if (!safeEqual(sha256(`${u.id}:${clean(ctx.body.code)}`), o.code_hash)) throw bad('That code is not correct.');
    q('UPDATE users SET phone_verified = 1 WHERE id = ?').run(u.id);
    q('DELETE FROM otps WHERE user_id = ?').run(u.id);
    return { user: publicUser(q('SELECT * FROM users WHERE id = ?').get(u.id)) };
  });

  router.post('/auth/forgot', async (ctx) => {
    limit('forgot-ip:' + ctx.ip, 10, 3600e3);
    const email = clean(ctx.body.email).toLowerCase();
    limit('forgot:' + email, 3, 3600e3);
    const u = q('SELECT * FROM users WHERE email = ?').get(email);
    if (u && u.password_hash !== 'deleted') {
      const token = randomToken();
      q('INSERT INTO resets (token_hash, user_id, expires_at) VALUES (?,?,?)').run(sha256(token), u.id, plus(30 * 60e3));
      const link = `${cfg.appUrl}/#reset/${token}`;
      notify.email(u.email, `Reset your ${cfg.brand} password`, `<p>Hi ${u.name.replace(/[<>&"]/g, '')},</p><p>Use this link to choose a new password. It works for 30 minutes and only once:</p><p><a href="${link}">${link}</a></p><p>If you did not ask for this, ignore this email.</p>`)
        .catch((e) => console.error('Reset email failed:', e.message));
    }
    return { ok: true }; // same answer whether or not the email exists
  });

  router.post('/auth/reset', async (ctx) => {
    limit('reset-ip:' + ctx.ip, 20, 3600e3);
    const password = String(ctx.body.password ?? '');
    if (password.length < 8 || password.length > 128) throw bad('Password must be 8-128 characters.');
    const th = sha256(String(ctx.body.token ?? ''));
    const r = q('SELECT * FROM resets WHERE token_hash = ?').get(th);
    if (!r || Date.parse(r.expires_at) < Date.now()) throw bad('This reset link is invalid or has expired. Please request a new one.');
    const hash = await hashPassword(password);
    tx(db, () => {
      q('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, r.user_id);
      q('DELETE FROM resets WHERE user_id = ?').run(r.user_id);
      q('DELETE FROM sessions WHERE user_id = ?').run(r.user_id); // sign out everywhere
    });
    return { ok: true };
  });

  // =============== CATALOG ===============
  router.get('/restaurants', () => {
    return q('SELECT * FROM restaurants WHERE active = 1 ORDER BY id').all().filter(restaurantVisible).map((r) => ({
      id: r.id, name: r.name, cuisine: r.cuisine, eta: r.eta, e: r.emoji, imageUrl: r.image_url, fssaiLicense: r.fssai_license, deliveryFee: r.delivery_fee,
      menu: q('SELECT id, name, price FROM menu_items WHERE restaurant_id = ? AND available = 1 ORDER BY id').all(r.id),
    }));
  });
  router.get('/services', () => q('SELECT * FROM services WHERE active = 1 ORDER BY id').all().map((s) => ({ id: s.id, name: s.name, desc: s.description, e: s.emoji, imageUrl: s.image_url, price: s.price, unit: s.unit })));

  // =============== COMMUNITY ===============
  const postRow = (p, mine) => ({ id: p.id, userId: p.user_id, user: p.name, text: p.text, likes: p.likes, liked: !!p.liked, comments: p.comments, createdAt: p.created_at, mine: p.user_id === mine });

  router.get('/posts', (ctx) => {
    const uid = ctx.user?.id ?? -1;
    const limitN = Math.min(Math.max(parseInt(ctx.query.get('limit')) || 20, 1), 50);
    const before = parseInt(ctx.query.get('before')) || 9e15;
    return q(`SELECT p.id, p.user_id, u.name, p.text, p.created_at,
        (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) likes,
        (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?)) comments,
        EXISTS(SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = ?) liked
      FROM posts p JOIN users u ON u.id = p.user_id
      WHERE p.id < ? AND p.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?)
      ORDER BY p.id DESC LIMIT ?`).all(uid, uid, before, uid, limitN).map((p) => postRow(p, uid));
  });

  const checkText = (t) => { if (cfg.bannedWords.some((w) => t.toLowerCase().includes(w))) throw bad('Your text contains words that are not allowed here.'); };

  router.post('/posts', (ctx) => {
    const u = need(ctx);
    limit('post:' + u.id, 20, 3600e3);
    const text = str(ctx.body.text, 'Post', 1, 280);
    checkText(text);
    const id = q('INSERT INTO posts (user_id, text, created_at) VALUES (?,?,?)').run(u.id, text, now()).lastInsertRowid;
    return postRow({ id, user_id: u.id, name: u.name, text, created_at: now(), likes: 0, liked: 0, comments: 0 }, u.id);
  });

  router.del('/posts/:id', (ctx) => {
    const u = need(ctx);
    const r = u.role === 'admin' ? q('DELETE FROM posts WHERE id = ?').run(ctx.params.id) : q('DELETE FROM posts WHERE id = ? AND user_id = ?').run(ctx.params.id, u.id);
    if (!r.changes) throw new HttpError(404, 'Post not found.');
    return { ok: true };
  });

  router.post('/posts/:id/like', (ctx) => {
    const u = need(ctx);
    const id = Number(ctx.params.id);
    if (!q('SELECT 1 FROM posts WHERE id = ?').get(id)) throw new HttpError(404, 'Post not found.');
    const del = q('DELETE FROM likes WHERE post_id = ? AND user_id = ?').run(id, u.id);
    if (!del.changes) q('INSERT INTO likes (post_id, user_id) VALUES (?,?)').run(id, u.id);
    return { liked: !del.changes, likes: q('SELECT COUNT(*) n FROM likes WHERE post_id = ?').get(id).n };
  });

  router.get('/posts/:id/comments', (ctx) => {
    const uid = ctx.user?.id ?? -1;
    return q(`SELECT c.id, c.user_id, u.name, c.text, c.created_at FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.post_id = ? AND c.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?) ORDER BY c.id LIMIT 200`)
      .all(ctx.params.id, uid).map((c) => ({ id: c.id, userId: c.user_id, user: c.name, text: c.text, createdAt: c.created_at }));
  });

  router.post('/posts/:id/comments', (ctx) => {
    const u = need(ctx);
    limit('comment:' + u.id, 60, 3600e3);
    const id = Number(ctx.params.id);
    if (!q('SELECT 1 FROM posts WHERE id = ?').get(id)) throw new HttpError(404, 'Post not found.');
    const text = str(ctx.body.text, 'Comment', 1, 280);
    checkText(text);
    const cid = q('INSERT INTO comments (post_id, user_id, text, created_at) VALUES (?,?,?,?)').run(id, u.id, text, now()).lastInsertRowid;
    return { id: cid, userId: u.id, user: u.name, text, createdAt: now() };
  });

  router.post('/posts/:id/report', (ctx) => {
    const u = need(ctx);
    const id = Number(ctx.params.id);
    if (!q('SELECT 1 FROM posts WHERE id = ?').get(id)) throw new HttpError(404, 'Post not found.');
    q('INSERT OR IGNORE INTO reports (post_id, user_id, reason, created_at) VALUES (?,?,?,?)').run(id, u.id, clean(ctx.body.reason).slice(0, 200), now());
    return { ok: true };
  });

  router.post('/users/:id/block', (ctx) => {
    const u = need(ctx);
    const target = Number(ctx.params.id);
    if (target === u.id) throw bad('You cannot block yourself.');
    if (!q('SELECT 1 FROM users WHERE id = ?').get(target)) throw new HttpError(404, 'User not found.');
    q('INSERT OR IGNORE INTO blocks (user_id, blocked_id) VALUES (?,?)').run(u.id, target);
    return { ok: true };
  });

  // =============== ORDERS ===============
  router.get('/orders', (ctx) => q('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(need(ctx).id).map(publicOrder));

  router.post('/orders', (ctx) => {
    const u = needVerified(ctx);
    limit('order:' + u.id, 30, 3600e3);
    const b = ctx.body;
    const kind = b.kind;
    const address = str(b.address, 'Address', 5, 300);
    const coords = coordsOf(b);
    const method = b.method || (cfg.onlinePayments ? 'online' : 'cod');
    if (method === 'online' && !cfg.onlinePayments) throw bad('Online payment is not available right now.');
    if (method === 'cod' && !cfg.allowCod) throw bad('Cash on delivery is not available.');
    if (!['online', 'cod'].includes(method)) throw bad('Choose a payment method.');

    let order;
    if (kind === 'Food') {
      const r = q('SELECT * FROM restaurants WHERE id = ?').get(Number(b.refId));
      if (!r || !restaurantVisible(r)) throw bad('This restaurant is not available.');
      let priced;
      try { priced = priceFood(b.items, q('SELECT * FROM menu_items WHERE restaurant_id = ?').all(r.id)); } catch (m) { if (typeof m === 'string') throw bad(m); throw m; }
      const areaError = checkDeliveryArea(r, coords, cfg.requireCoords);
      if (areaError) throw bad(areaError);
      order = {
        ref: r.id, title: r.name, detail: priced.lines.map((l) => `${l.qty}× ${l.name}`).join(', '), items: JSON.stringify(priced.lines), slot: null,
        fee: r.delivery_fee, amount: priced.subtotal + r.delivery_fee, eta: `${r.eta} min`,
      };
    } else if (kind === 'Service') {
      const s = q('SELECT * FROM services WHERE id = ? AND active = 1').get(Number(b.refId));
      if (!s) throw bad('This service is not available.');
      if (!cfg.slots.includes(b.slot)) throw bad('Please choose a time slot.');
      order = { ref: s.id, title: s.name, detail: b.slot, items: null, slot: b.slot, fee: 0, amount: s.price, eta: 'Provider will be assigned' };
    } else throw bad('Unknown order type.');

    const status = method === 'online' ? 'Pending payment' : 'Confirmed';
    const t = now();
    const id = q(`INSERT INTO orders (user_id, kind, ref_id, title, detail, items_json, slot, address, lat, lng, amount, delivery_fee, method, status, eta, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(u.id, kind, order.ref, order.title, order.detail, order.items, order.slot, address, coords?.lat ?? null, coords?.lng ?? null, order.amount, order.fee, method, status, order.eta, t, t).lastInsertRowid;
    return publicOrder(getOrder(id));
  });

  router.post('/orders/:id/cancel', async (ctx) => {
    const u = need(ctx);
    const o = getOrder(Number(ctx.params.id), u.id);
    if (!o) throw new HttpError(404, 'Order not found.');
    const r = q("UPDATE orders SET status='Cancelled', updated_at=? WHERE id=? AND user_id=? AND status IN ('Pending payment','Confirmed')").run(now(), o.id, u.id);
    if (!r.changes) throw bad('This order can no longer be cancelled. Please contact support.');
    await refundIfPaid(getOrder(o.id));
    return publicOrder(getOrder(o.id));
  });

  // =============== PAYMENTS ===============
  router.post('/payments/create', async (ctx) => {
    const u = need(ctx);
    if (!rzp.enabled) throw bad('Online payment is not available right now.');
    const o = getOrder(Number(ctx.body.orderId), u.id);
    if (!o || o.method !== 'online' || o.status !== 'Pending payment') throw bad('This order cannot be paid.');
    let rzpOrderId = o.rzp_order_id;
    let amountPaise = o.amount * 100;
    if (!rzpOrderId) {
      let r;
      try { r = await rzp.createOrder(o.amount, `nb_${o.id}`); } catch (e) { console.error('Razorpay order failed:', e.message); throw new HttpError(502, 'Could not start the payment. Please try again.'); }
      rzpOrderId = r.id; amountPaise = r.amount;
      q('UPDATE orders SET rzp_order_id = ?, updated_at = ? WHERE id = ?').run(rzpOrderId, now(), o.id);
    }
    return { keyId: rzp.keyId, rzpOrderId, amount: amountPaise, currency: 'INR', prefill: { name: u.name, email: u.email, contact: u.phone } };
  });

  router.post('/payments/verify', async (ctx) => {
    const u = need(ctx);
    const { orderId, razorpay_payment_id: pid, razorpay_signature: sig } = ctx.body;
    const o = getOrder(Number(orderId), u.id);
    if (!o || !o.rzp_order_id || !pid) throw bad('Payment could not be verified.');
    // Use the order id saved on OUR server, never the one the browser sends.
    if (!rzp.verifyCheckout(o.rzp_order_id, String(pid), sig)) throw bad('Payment could not be verified.');
    return publicOrder(await onPaymentCaptured(o, String(pid)));
  });

  // Razorpay calls this by itself, so the order is confirmed even if the customer closes the browser.
  router.post('/payments/webhook', async (ctx) => {
    if (!rzp.hasWebhookSecret) throw new HttpError(503, 'Webhook is not configured.');
    if (!rzp.verifyWebhook(ctx.rawBody, ctx.req.headers['x-razorpay-signature'])) throw new HttpError(400, 'Bad signature.');
    let ev; try { ev = JSON.parse(ctx.rawBody); } catch { throw bad('Bad payload.'); }
    if (ev.event === 'payment.captured' || ev.event === 'order.paid') {
      const pay = ev.payload?.payment?.entity;
      const rzpOrderId = pay?.order_id || ev.payload?.order?.entity?.id;
      const o = rzpOrderId && q('SELECT * FROM orders WHERE rzp_order_id = ?').get(rzpOrderId);
      if (o && pay?.id && pay.amount === o.amount * 100) await onPaymentCaptured(o, pay.id);
    }
    return { ok: true };
  }, { raw: true });

  // =============== PARTNERS (restaurants, providers, riders) ===============
  router.get('/partner/orders', (ctx) => {
    needRole(ctx, 'partner', 'admin');
    return q(`SELECT o.*, u.name cname, u.phone cphone FROM orders o JOIN users u ON u.id = o.user_id
      WHERE o.status IN ('Confirmed','Preparing','Out for delivery','On the way') ORDER BY o.id DESC LIMIT 200`).all().map((o) => ({
      ...publicOrder(o), customer: o.cname, phone: o.cphone, lat: o.lat, lng: o.lng, next: (FLOW[o.kind]?.[o.status]) || [],
    }));
  });

  router.patch('/orders/:id/status', async (ctx) => {
    needRole(ctx, 'partner', 'admin');
    const o = getOrder(Number(ctx.params.id));
    if (!o) throw new HttpError(404, 'Order not found.');
    const to = ctx.body.status;
    if (!(FLOW[o.kind]?.[o.status] || []).includes(to)) throw bad(`Cannot change from "${o.status}" to "${to}".`);
    const paid = to === 'Completed' && o.method === 'cod' ? ", payment_status='paid'" : '';
    const r = q(`UPDATE orders SET status = ?${paid}, updated_at = ? WHERE id = ? AND status = ?`).run(to, now(), o.id, o.status);
    if (!r.changes) throw new HttpError(409, 'This order was just updated by someone else. Refresh and try again.');
    if (to === 'Cancelled') await refundIfPaid(getOrder(o.id));
    return publicOrder(getOrder(o.id));
  });

  // =============== ADMIN: onboard restaurants and services ===============
  const rest = (b, existing = {}) => {
    const out = { ...existing };
    if (b.name !== undefined) out.name = str(b.name, 'Name', 2, 100);
    if (b.cuisine !== undefined) out.cuisine = str(b.cuisine, 'Cuisine', 2, 50);
    if (b.eta !== undefined) out.eta = Math.min(Math.max(parseInt(b.eta) || 30, 5), 180);
    if (b.emoji !== undefined) out.emoji = clean(b.emoji).slice(0, 8);
    if (b.imageUrl !== undefined) { const v = clean(b.imageUrl); if (v && !/^https:\/\//.test(v)) throw bad('Image address must start with https://'); out.image_url = v || null; }
    if (b.fssaiLicense !== undefined) { const v = clean(b.fssaiLicense); if (v && !/^\d{14}$/.test(v)) throw bad('FSSAI licence number must be 14 digits.'); out.fssai_license = v || null; }
    if (b.lat !== undefined || b.lng !== undefined) { const c = coordsOf(b); out.lat = c?.lat ?? null; out.lng = c?.lng ?? null; }
    if (b.radiusKm !== undefined) out.radius_km = Math.min(Math.max(Number(b.radiusKm) || 6, 0.5), 50);
    if (b.deliveryFee !== undefined) out.delivery_fee = Math.min(Math.max(parseInt(b.deliveryFee) || 0, 0), 500);
    if (b.active !== undefined) out.active = b.active ? 1 : 0;
    return out;
  };
  const COLS = ['name', 'cuisine', 'eta', 'emoji', 'image_url', 'fssai_license', 'lat', 'lng', 'radius_km', 'delivery_fee', 'active'];

  router.post('/admin/restaurants', (ctx) => {
    needRole(ctx, 'admin');
    const r = rest(ctx.body, { eta: 30, radius_km: 6, delivery_fee: 30, active: 1 });
    if (!r.name || !r.cuisine) throw bad('Name and cuisine are required.');
    if (!r.fssai_license && !cfg.allowUnlicensed) throw bad('An FSSAI licence number is required to list a restaurant.');
    const menu = Array.isArray(ctx.body.menu) ? ctx.body.menu : [];
    const id = tx(db, () => {
      const rid = q(`INSERT INTO restaurants (${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')})`).run(...COLS.map((c) => r[c] ?? null)).lastInsertRowid;
      for (const m of menu) q('INSERT INTO menu_items (restaurant_id, name, price) VALUES (?,?,?)').run(rid, str(m.name, 'Item name', 1, 100), Math.min(Math.max(parseInt(m.price) || 0, 1), 100000));
      return rid;
    });
    return { id };
  });

  router.patch('/admin/restaurants/:id', (ctx) => {
    needRole(ctx, 'admin');
    const cur = q('SELECT * FROM restaurants WHERE id = ?').get(Number(ctx.params.id));
    if (!cur) throw new HttpError(404, 'Restaurant not found.');
    const r = rest(ctx.body, { ...cur });
    q(`UPDATE restaurants SET ${COLS.map((c) => c + ' = ?').join(',')} WHERE id = ?`).run(...COLS.map((c) => r[c] ?? null), cur.id);
    return { ok: true };
  });

  router.post('/admin/services', (ctx) => {
    needRole(ctx, 'admin');
    const b = ctx.body;
    const id = q('INSERT INTO services (name, description, emoji, image_url, price, unit) VALUES (?,?,?,?,?,?)').run(
      str(b.name, 'Name', 2, 100), clean(b.desc).slice(0, 200), clean(b.emoji).slice(0, 8), /^https:\/\//.test(b.imageUrl || '') ? b.imageUrl : null,
      Math.min(Math.max(parseInt(b.price) || 0, 1), 100000), clean(b.unit).slice(0, 40)).lastInsertRowid;
    return { id };
  });

  // =============== SERVER ===============
  const staticFile = (ctx) => {
    if (!cfg.serveStatic) return false;
    const { res, req } = ctx;
    let p = path.normalize(path.join(cfg.staticDir, decodeURIComponent(ctx.url.pathname)));
    if (!p.startsWith(cfg.staticDir)) return false;
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(cfg.staticDir, 'index.html'); // single-page app fallback
    if (!fs.existsSync(p)) return false;
    const ext = path.extname(p);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': p.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache' });
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(p).pipe(res);
    return true;
  };

  const send = (res, status, data, extra = {}) => {
    const body = JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
    res.end(body);
  };

  const server = http.createServer(async (req, res) => {
    const ctx = { req, res, cfg, db, setCookies: [], body: {}, rawBody: '', user: null, params: {} };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    try {
      ctx.url = new URL(req.url, 'http://x');
      ctx.query = ctx.url.searchParams;
      ctx.ip = (cfg.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || 'unknown';

      // CORS: only your own website addresses may call the API with cookies
      const origin = req.headers.origin;
      const sameOrigin = origin && (() => { try { return new URL(origin).host === req.headers.host; } catch { return false; } })();
      const allowed = origin && (cfg.corsOrigins.includes(origin) || sameOrigin);
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(allowed ? 204 : 403, { 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' });
        return res.end();
      }

      const { route, params, pathMatched } = router.find(req.method === 'HEAD' ? 'GET' : req.method, ctx.url.pathname);
      if (!route) {
        if (req.method === 'GET' || req.method === 'HEAD') { if (staticFile(ctx)) return; }
        return send(res, pathMatched ? 405 : 404, { message: pathMatched ? 'Method not allowed.' : 'Not found.' });
      }
      ctx.params = params;

      // CSRF: browsers always send Origin on cross-site POSTs; reject anything not from your website
      if (!['GET', 'HEAD'].includes(req.method) && origin && !allowed) throw new HttpError(403, 'Request blocked.');

      if (!['GET', 'HEAD', 'DELETE'].includes(req.method) || req.headers['content-length']) {
        ctx.rawBody = await readBody(req);
        if (!route.opts.raw && ctx.rawBody) {
          try { ctx.body = JSON.parse(ctx.rawBody); } catch { throw bad('Invalid request.'); }
          if (!ctx.body || typeof ctx.body !== 'object' || Array.isArray(ctx.body)) throw bad('Invalid request.');
        }
      }

      const tok = parseCookies(req.headers.cookie)[COOKIE];
      if (tok) ctx.user = q(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(tok), now()) || null;

      const data = await route.handler(ctx);
      send(res, 200, data, ctx.setCookies.length ? { 'Set-Cookie': ctx.setCookies } : {});
    } catch (e) {
      if (e instanceof HttpError) send(res, e.status, { message: e.message, code: e.code }, ctx.setCookies.length ? { 'Set-Cookie': ctx.setCookies } : {});
      else { console.error('Server error:', e); send(res, 500, { message: 'Something went wrong. Please try again.' }); }
    }
  });

  // remove expired sessions, codes and reset links once an hour
  const sweep = setInterval(() => {
    const t = now();
    for (const tbl of ['sessions', 'otps', 'resets']) q(`DELETE FROM ${tbl} WHERE expires_at < ?`).run(t);
  }, 3600e3);
  sweep.unref();

  return { server, db, notify, close: () => new Promise((r) => { clearInterval(sweep); server.close(() => { try { db.close(); } catch { /* closed */ } r(); }); }) };
}
